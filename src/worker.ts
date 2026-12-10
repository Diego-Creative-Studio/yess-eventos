import { quoteAudience } from './data/event-equipment'
import { recordQuote, sendQuoteNotification, type QuoteEmail } from './lib/quote-delivery'

interface Env {
	ASSETS: { fetch(request: Request): Promise<Response> }
	TURNSTILE_SECRET_KEY?: string
	QUOTE_SHEETS_CREDENTIALS?: string
	QUOTE_SHEET_ID?: string
	QUOTE_EMAIL_RECIPIENTS?: string
	QUOTE_LOCAL_DELIVERY?: string
	QUOTE_EMAIL?: QuoteEmail
}

const formPath = '/api/orcamento'
const verifyUrl = 'https://challenges.cloudflare.com/turnstile/v0/siteverify'
const turnstileTestSecret = '1x0000000000000000000000000000000AA'
const maxBodyBytes = 64_000
const fieldLimits = {
	name: 120,
	phone: 30,
	email: 200,
	date: 10,
	audience: 60,
	location: 160,
	event_venue: 160,
	services: 1500,
	message: 3000,
	source_page: 500,
} as const
export type Quote = Record<keyof typeof fieldLimits, string>

function reply(status: number, message?: string, code?: string) {
	return Response.json(
		{ success: status === 200, ...(message && { message }), ...(code && { code }) },
		{ status, headers: { 'Cache-Control': 'no-store' } },
	)
}

async function readForm(request: Request) {
	const reader = request.body?.getReader()
	if (!reader) return null
	const decoder = new TextDecoder()
	let size = 0
	let body = ''
	for (;;) {
		const { done, value } = await reader.read()
		if (done) return new URLSearchParams(body + decoder.decode())
		size += value.byteLength
		if (size > maxBodyBytes) {
			await reader.cancel()
			return null
		}
		body += decoder.decode(value, { stream: true })
	}
}

function readQuote(form: URLSearchParams) {
	const quote = Object.fromEntries(
		Object.keys(fieldLimits).map((field) => [field, form.get(field)?.trim() ?? '']),
	) as Quote
	const eventDate = new Date(quote.date)
	if (
		Object.entries(fieldLimits).some(
			([field, limit]) => quote[field as keyof typeof quote].length > limit,
		)
	) {
		return { error: 'Um dos campos excede o tamanho permitido. Reduza o texto e tente novamente.' }
	}

	if (!quote.name) return { error: 'Preencha o nome.' }
	if (!quote.location) return { error: 'Preencha o município do evento.' }
	if (!quote.services) return { error: 'Marque pelo menos um serviço.' }
	if (!/^\d{10,15}$/.test(quote.phone.replace(/[\s()+.-]/g, ''))) {
		return { error: 'Informe um número de WhatsApp com DDD. Exemplo: (11) 99999-0000.' }
	}
	if (quote.email && !/^[^\s@\p{Cc}]+@[^\s@\p{Cc}]+\.[^\s@\p{Cc}]+$/u.test(quote.email)) {
		return { error: 'Informe um e-mail válido ou deixe esse campo em branco.' }
	}
	if (
		!/^\d{4}-\d{2}-\d{2}$/.test(quote.date) ||
		!Number.isFinite(eventDate.valueOf()) ||
		eventDate.toISOString().slice(0, 10) !== quote.date
	) {
		return { error: 'Selecione uma data válida para o evento.' }
	}
	if (!quoteAudience.includes(quote.audience))
		return { error: 'Selecione a quantidade de pessoas.' }
	if (!/^\/(?!\/)[^?#]*$/.test(quote.source_page)) {
		return { error: 'Recarregue a página e tente enviar novamente.' }
	}

	return { quote }
}

async function submitQuote(request: Request, env: Env, url: URL) {
	if (request.method !== 'POST') return reply(405, 'Método de envio inválido.')
	if (request.headers.get('Origin') !== url.origin) return reply(403, 'Origem de envio inválida.')
	if (!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) {
		return reply(415, 'Formato de envio inválido.')
	}

	const unavailable = 'Não foi possível confirmar o envio. Tente novamente em instantes.'
	const localTest =
		env.TURNSTILE_SECRET_KEY === turnstileTestSecret &&
		(url.hostname === 'localhost' || url.hostname === '127.0.0.1')
	const simulateDelivery = localTest && env.QUOTE_LOCAL_DELIVERY !== 'real'
	const recipients = [
		...new Set(
			env.QUOTE_EMAIL_RECIPIENTS?.split(',')
				.map((email) => email.trim())
				.filter(Boolean),
		),
	]
	if (
		!env.TURNSTILE_SECRET_KEY ||
		!env.QUOTE_EMAIL ||
		(!simulateDelivery &&
			(!env.QUOTE_SHEETS_CREDENTIALS || !env.QUOTE_SHEET_ID || !recipients.length))
	) {
		return reply(503, unavailable)
	}

	let step = 'form'
	try {
		const form = await readForm(request)
		if (!form) return reply(400, 'O pedido está incompleto ou excede o tamanho permitido.')
		if (form.get('_honey')) return reply(400, 'Não foi possível validar o pedido.')
		const result = readQuote(form)
		if (!result.quote) return reply(400, result.error)
		const { quote } = result

		const challengeMessage =
			'Não foi possível confirmar a verificação de segurança. Tente novamente.'
		const token = form.get('cf-turnstile-response')
		if (!token || token.length > 2048) return reply(403, challengeMessage)

		step = 'challenge'
		const verification = await fetch(verifyUrl, {
			method: 'POST',
			body: new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token }),
			signal: AbortSignal.timeout(5000),
		})
		if (!verification.ok) return reply(503, unavailable)
		const challenge = (await verification.json()) as {
			success?: boolean
			action?: string
			hostname?: string
		}
		// A resposta da chave de teste usa hostname e action fictícios.
		if (
			challenge.success !== true ||
			(!localTest && (challenge.action !== 'quote' || challenge.hostname !== url.hostname))
		) {
			return reply(403, challengeMessage)
		}

		if (simulateDelivery) {
			return reply(200, 'Teste local concluído. Sem envio de e-mail ou registro na planilha.')
		}

		if (!env.QUOTE_SHEETS_CREDENTIALS || !env.QUOTE_SHEET_ID) return reply(503, unavailable)
		step = 'spreadsheet'
		const range = await recordQuote(quote, env.QUOTE_SHEETS_CREDENTIALS, env.QUOTE_SHEET_ID)
		try {
			await sendQuoteNotification(quote, env.QUOTE_EMAIL, recipients)
			return reply(200)
		} catch (error) {
			console.error(
				'Quote recorded; email notification failed',
				range,
				error instanceof Error && 'code' in error ? error.code : 'unknown',
			)
			return reply(
				200,
				localTest ? 'Pedido registrado na planilha. O envio do e-mail falhou.' : undefined,
				'notification_failed',
			)
		}
	} catch (error) {
		const kind = error instanceof Error ? error.name : 'unknown'
		const detail =
			error instanceof Error
				? error.message.match(
						/network connection lost|failed to fetch|invalid url|cross-zone|redirect|protocol|disallowed|internal error/i,
					)?.[0]
				: undefined
		console.error('Quote submission failed', step, kind, detail)
		return reply(502, unavailable, [step, kind, detail].filter(Boolean).join('_'))
	}
}

export default {
	fetch(request: Request, env: Env) {
		const url = new URL(request.url)
		if (url.pathname === formPath) return submitQuote(request, env, url)
		return env.ASSETS.fetch(request)
	},
}
