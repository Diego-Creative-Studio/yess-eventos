// @ts-check
import { defineConfig, fontProviders } from 'astro/config'
import alpinejs from '@astrojs/alpinejs'
import sitemap from '@astrojs/sitemap'
import tailwindcss from '@tailwindcss/vite'
import privacy from './src/data/privacy.json'

const site = 'https://yessproducoes.com.br'

/** @type {import('astro').AstroIntegration} */
const localQuoteForm = {
	name: 'yess-local-quote-form',
	hooks: {
		'astro:config:setup': ({ command, injectRoute }) => {
			if (command !== 'dev') return
			injectRoute({
				pattern: '/api/orcamento',
				entrypoint: new URL('./src/dev/quote-route.ts', import.meta.url),
			})
		},
	},
}

export default defineConfig({
	site,
	trailingSlash: 'always',
	redirects: {
		'/locacao-de-equipamentos-para-eventos/': '/estrutura-audiovisual-para-eventos/',
		'/locacao/microfones/': '/equipamentos/microfones/',
		'/locacao/caixas-de-som/': '/equipamentos/caixas-de-som/',
		'/locacao/moving-heads/': '/equipamentos/moving-heads/',
		'/locacao/projetores-epson/': '/equipamentos/projetores-epson/',
		'/locacao/tvs/': '/equipamentos/tvs/',
		'/solucoes/painel-de-led/sao-paulo/': '/painel-de-led-para-eventos-em-sao-paulo/',
		'/solucoes/painel-de-led/guarulhos/': '/painel-de-led-para-eventos-em-guarulhos/',
		'/solucoes/painel-de-led/zona-sul/': '/painel-de-led-para-eventos-na-zona-sul/',
	},
	image: {
		layout: 'constrained',
	},
	fonts: [
		{
			name: 'Plus Jakarta Sans',
			cssVariable: '--font-jakarta',
			provider: fontProviders.google(),
			weights: ['400 800'],
			styles: ['normal'],
			subsets: ['latin', 'latin-ext'],
			fallbacks: ['Arial', 'sans-serif'],
			// O ajuste automático ampliava o Arial e mudava as quebras antes da fonte carregar.
			optimizedFallbacks: false,
		},
		{
			name: 'Inter',
			cssVariable: '--font-inter',
			provider: fontProviders.google(),
			weights: ['400 700'],
			styles: ['normal'],
			subsets: ['latin', 'latin-ext'],
			fallbacks: ['Arial', 'sans-serif'],
			optimizedFallbacks: false,
		},
	],
	vite: {
		plugins: [tailwindcss()],
	},
	integrations: [
		localQuoteForm,
		alpinejs(),
		sitemap({
			filter: (page) => {
				const path = new URL(page).pathname
				return (
					!/^\/(locacao|solucoes)\//.test(path) && (privacy.approved || path !== '/privacidade/')
				)
			},
		}),
	],
})
