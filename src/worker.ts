import { quoteAudience } from './data/event-equipment'

interface Env {
	ASSETS: { fetch(request: Request): Promise<Response> }
	TURNSTILE_SECRET_KEY?: string
	QUOTE_MAKE_WEBHOOK_URL?: string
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
	) as Record<keyof typeof fieldLimits, string>
	const eventDate = new Date(quote.date)
	if (
		Object.entries(fieldLimits).some(
			([field, limit]) => quote[field as keyof typeof quote].length > limit,
		)
	) {
		return null
	}

	if (
		!quote.name ||
		!quote.location ||
		!quote.services ||
		!/^\d{10,15}$/.test(quote.phone.replace(/[\s()+.-]/g, '')) ||
		(quote.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(quote.email)) ||
		!/^\d{4}-\d{2}-\d{2}$/.test(quote.date) ||
		!Number.isFinite(eventDate.valueOf()) ||
		eventDate.toISOString().slice(0, 10) !== quote.date ||
		!quoteAudience.includes(quote.audience) ||
		!/^\/(?!\/)[^?#]*$/.test(quote.source_page)
	)
		return null

	return quote
}

async function submitQuote(request: Request, env: Env, url: URL) {
	if (request.method !== 'POST') return reply(405, 'Método de envio inválido.')
	if (request.headers.get('Origin') !== url.origin) return reply(403, 'Origem de envio inválida.')
	if (!request.headers.get('Content-Type')?.startsWith('application/x-www-form-urlencoded')) {
		return reply(415, 'Formato de envio inválido.')
	}

	const unavailable = 'Não foi possível confirmar o envio. Tente novamente em instantes.'
	if (!env.TURNSTILE_SECRET_KEY || !env.QUOTE_MAKE_WEBHOOK_URL) return reply(503, unavailable)

	let step = 'form'
	try {
		const form = await readForm(request)
		if (!form) return reply(400, 'O pedido está incompleto ou excede o tamanho permitido.')
		if (form.get('_honey')) return reply(400, 'Não foi possível validar o pedido.')
		const quote = readQuote(form)
		if (!quote) return reply(400, 'Confira os dados do pedido e tente novamente.')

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
		const localTest =
			env.TURNSTILE_SECRET_KEY === turnstileTestSecret &&
			(url.hostname === 'localhost' || url.hostname === '127.0.0.1')
		if (
			challenge.success !== true ||
			(!localTest && (challenge.action !== 'quote' || challenge.hostname !== url.hostname))
		) {
			return reply(403, challengeMessage)
		}

		step = 'delivery'
		const deliveryUrl = URL.parse(env.QUOTE_MAKE_WEBHOOK_URL.trim())
		if (!deliveryUrl || deliveryUrl.protocol !== 'https:') {
			return reply(503, unavailable, 'delivery_config')
		}
		const delivery = await fetch(deliveryUrl, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
			body: JSON.stringify(quote),
			redirect: 'manual',
			signal: AbortSignal.timeout(18000),
		})
		if (!delivery.ok) return reply(502, unavailable, `delivery_http_${delivery.status}`)
		const confirmation = (await delivery.json()) as { success?: boolean }
		return confirmation?.success === true
			? reply(200)
			: reply(502, unavailable, 'delivery_unconfirmed')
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
