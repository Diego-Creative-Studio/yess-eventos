import type { APIRoute } from 'astro'
import worker from '../worker'

export const prerender = false

export const POST: APIRoute = async ({ request }) => {
	const url = new URL(request.url)
	if (
		!['localhost', '127.0.0.1'].includes(url.hostname) ||
		request.headers.get('Origin') !== url.origin
	) {
		return Response.json({ success: false, message: 'Origem de envio inválida.' }, { status: 403 })
	}

	if (import.meta.env.QUOTE_LOCAL_DELIVERY === 'real') {
		const target = new URL('http://127.0.0.1:8790/api/orcamento')
		const forwarded = new Request(target, request)
		forwarded.headers.set('Origin', target.origin)
		try {
			return await fetch(forwarded, { redirect: 'error', signal: AbortSignal.timeout(24000) })
		} catch {
			return Response.json(
				{
					success: false,
					message: 'O Worker local de orçamento está indisponível. Confira se ele está rodando.',
				},
				{ status: 503 },
			)
		}
	}

	return worker.fetch(new Request(new URL('/api/orcamento', url), request), {
		ASSETS: { fetch: async () => new Response(null, { status: 404 }) },
		TURNSTILE_SECRET_KEY: '1x0000000000000000000000000000000AA',
		QUOTE_EMAIL: { send: async () => ({ messageId: 'local-simulation' }) },
	})
}
