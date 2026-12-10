import type { Quote } from '../worker'

interface GoogleCredentials {
	client_email: string
	private_key: string
}

export interface QuoteEmail {
	send(message: {
		from: { email: string; name: string }
		to: string[]
		subject: string
		text: string
		replyTo?: string
	}): Promise<{ messageId: string }>
}

const tokenUrl = 'https://oauth2.googleapis.com/token'
const encoder = new TextEncoder()

function base64Url(data: Uint8Array) {
	return btoa(String.fromCharCode(...data))
		.replaceAll('+', '-')
		.replaceAll('/', '_')
		.replace(/=+$/, '')
}

async function getAccessToken(credentials: GoogleCredentials) {
	const issuedAt = Math.floor(Date.now() / 1000)
	const header = base64Url(encoder.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })))
	const claims = base64Url(
		encoder.encode(
			JSON.stringify({
				iss: credentials.client_email,
				scope: 'https://www.googleapis.com/auth/spreadsheets',
				aud: tokenUrl,
				iat: issuedAt,
				exp: issuedAt + 300,
			}),
		),
	)
	const unsigned = `${header}.${claims}`
	const privateKey = credentials.private_key.replace(/-----[^-]+-----|\s/g, '')
	const key = await crypto.subtle.importKey(
		'pkcs8',
		Uint8Array.from(atob(privateKey), (character) => character.charCodeAt(0)),
		{ name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
		false,
		['sign'],
	)
	const signature = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, encoder.encode(unsigned))
	const response = await fetch(tokenUrl, {
		method: 'POST',
		body: new URLSearchParams({
			grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
			assertion: `${unsigned}.${base64Url(new Uint8Array(signature))}`,
		}),
		signal: AbortSignal.timeout(5000),
	})
	if (!response.ok) throw new Error('GoogleOAuthError')
	const result = (await response.json()) as { access_token?: string }
	if (!result.access_token) throw new Error('GoogleOAuthError')
	return result.access_token
}

const dateTimeFormat = new Intl.DateTimeFormat('pt-BR', {
	dateStyle: 'short',
	timeStyle: 'medium',
	timeZone: 'America/Sao_Paulo',
})

function formatEventDate(date: string) {
	return date.split('-').reverse().join('/')
}

export async function recordQuote(quote: Quote, credentialJson: string, sheetId: string) {
	const token = await getAccessToken(JSON.parse(credentialJson) as GoogleCredentials)
	const url = new URL(
		`https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(sheetId)}/values/${encodeURIComponent("'Página1'!A:J")}:append`,
	)
	url.searchParams.set('valueInputOption', 'RAW')
	url.searchParams.set('insertDataOption', 'INSERT_ROWS')
	const response = await fetch(url, {
		method: 'POST',
		headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
		body: JSON.stringify({
			values: [
				[
					dateTimeFormat.format(new Date()).replace(', ', ' '),
					'Formulário',
					quote.name,
					quote.phone,
					quote.email,
					quote.services,
					quote.location,
					formatEventDate(quote.date),
					'Novo',
					quote.message,
				],
			],
		}),
		signal: AbortSignal.timeout(8000),
	})
	if (!response.ok) throw new Error('GoogleSheetsError')
	const result = (await response.json()) as {
		updates?: { updatedRange?: string; updatedRows?: number }
	}
	if (result.updates?.updatedRows !== 1 || !result.updates.updatedRange) {
		throw new Error('GoogleSheetsError')
	}
	return result.updates.updatedRange
}

export function sendQuoteNotification(quote: Quote, email: QuoteEmail, recipients: string[]) {
	return email.send({
		from: { email: 'contato@yessproducoes.com.br', name: 'YESS Orçamentos' },
		to: recipients,
		subject: 'Novo pedido de orçamento pelo site da YESS',
		...(quote.email && { replyTo: quote.email }),
		text: [
			'Pedido de orçamento',
			`Nome: ${quote.name}`,
			`Telefone: ${quote.phone}`,
			`E-mail: ${quote.email || 'Não informado'}`,
			`Data: ${formatEventDate(quote.date)}`,
			`Público: ${quote.audience}`,
			`Cidade: ${quote.location}`,
			`Local: ${quote.event_venue}`,
			`Serviços: ${quote.services}`,
			`Detalhes: ${quote.message}`,
			`Página: ${quote.source_page}`,
		].join('\n'),
	})
}
