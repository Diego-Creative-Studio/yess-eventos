// Fonte: Anatel, lista de municípios do Código Nacional 11 (seção 6.5).
// https://www.anatel.gov.br/Portal/verificaDocumentos/documento.asp?numeroPublicacao=272945#page=79
export const coveredMunicipalities = [
	'Alumínio',
	'Araçariguama',
	'Arujá',
	'Atibaia',
	'Barueri',
	'Biritiba Mirim',
	'Bom Jesus dos Perdões',
	'Bragança Paulista',
	'Cabreúva',
	'Caieiras',
	'Cajamar',
	'Campo Limpo Paulista',
	'Carapicuíba',
	'Cotia',
	'Diadema',
	'Embu das Artes',
	'Embu-Guaçu',
	'Ferraz de Vasconcelos',
	'Francisco Morato',
	'Franco da Rocha',
	'Guararema',
	'Guarulhos',
	'Igaratá',
	'Itapecerica da Serra',
	'Itapevi',
	'Itaquaquecetuba',
	'Itatiba',
	'Itu',
	'Itupeva',
	'Jandira',
	'Jarinu',
	'Joanópolis',
	'Jundiaí',
	'Juquitiba',
	'Mairinque',
	'Mairiporã',
	'Mauá',
	'Mogi das Cruzes',
	'Morungaba',
	'Nazaré Paulista',
	'Osasco',
	'Pedra Bela',
	'Pinhalzinho',
	'Piracaia',
	'Pirapora do Bom Jesus',
	'Poá',
	'Ribeirão Pires',
	'Rio Grande da Serra',
	'Salesópolis',
	'Salto',
	'Santa Isabel',
	'Santana de Parnaíba',
	'Santo André',
	'São Bernardo do Campo',
	'São Caetano do Sul',
	'São Lourenço da Serra',
	'São Paulo',
	'São Roque',
	'Suzano',
	'Taboão da Serra',
	'Tuiuti',
	'Vargem',
	'Vargem Grande Paulista',
	'Várzea Paulista',
] as const

const normalizeMunicipality = (name: string) =>
	name
		.normalize('NFD')
		.replace(/\p{M}/gu, '')
		.toLowerCase()
		.trim()
		.replace(/(?:\s*[-–—/,]\s*|\s+)sp$/, '')
		.replace(/[\s-]+/g, ' ')

const coveredNames = new Set(coveredMunicipalities.map(normalizeMunicipality))

export function isCoveredMunicipality(name: string): boolean {
	return coveredNames.has(normalizeMunicipality(name))
}

export const consultationLabel = 'Consultar disponibilidade'
export const coverageNotice =
	'Para eventos fora da nossa área de atendimento direto, envie o formulário com a data e o local. A equipe vai confirmar a disponibilidade.'
