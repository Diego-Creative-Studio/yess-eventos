# Formulário e controle de contatos

## Fluxo atual

O formulário envia o pedido para `POST /api/orcamento`. O Worker `website` valida
os campos e o token do Turnstile, grava na aba Página1 da planilha Yess Eventos
pela API do Google Sheets e envia a notificação pelo Cloudflare Email Sending.
O remetente é `contato@yessproducoes.com.br` (YESS Orçamentos) e, se o visitante
informar o e-mail, ele é usado em Responder para.

Os segredos do Worker são `TURNSTILE_SECRET_KEY`, `QUOTE_SHEETS_CREDENTIALS`,
`QUOTE_SHEET_ID` e `QUOTE_EMAIL_RECIPIENTS`. O Google Cloud usa uma conta de
serviço do projeto `yess-orcamentos-site`, compartilhada apenas na planilha.
A lista de destinatários contém as caixas verificadas que recebem os
encaminhamentos de `contato@` e `contato1@`. Se as caixas mudarem, atualize
também `QUOTE_EMAIL_RECIPIENTS` na Cloudflare.

Use a chave pública de teste em `PUBLIC_QUOTE_TURNSTILE_SITE_KEY` apenas em
desenvolvimento. Identifique envios que usam a planilha ou as caixas reais como
testes. Se o registro for gravado e o e-mail falhar, o Worker mantém a linha
e registra a falha nos logs para evitar uma nova linha por reenvio.

As instruções abaixo são históricas e descrevem a integração com FormSubmit e Make.

## Envio real pelo ambiente local

O `pnpm dev` simula o envio por padrão. Para gravar na planilha e enviar e-mail
de verdade, use um arquivo `.env.local`, ignorado pelo Git, com estas variáveis:

```dotenv
QUOTE_LOCAL_DELIVERY=real
PUBLIC_QUOTE_TURNSTILE_SITE_KEY=1x00000000000000000000AA
TURNSTILE_SECRET_KEY=1x0000000000000000000000000000000AA
QUOTE_SHEETS_CREDENTIALS='{"client_email":"...","private_key":"..."}'
QUOTE_SHEET_ID=...
QUOTE_EMAIL_RECIPIENTS=...
```

Use as credenciais da conta de serviço autorizada na planilha e informe os
destinatários que devem receber os testes. Entre no Wrangler com acesso à
conta Cloudflare da YESS. Gere `dist` com `pnpm build` se o diretório ainda não
existir. Depois, deixe estes comandos rodando em dois terminais:

```sh
pnpm exec wrangler dev --ip 127.0.0.1 --port 8790 --env-file .env.local
pnpm dev
```

Abra `http://localhost:4321/contato/`. O Astro encaminha os pedidos ao Worker
local, que usa a planilha indicada e a conexão remota de envio de e-mail da
Cloudflare. As chaves de teste do Turnstile são aceitas pelo Worker em loopback.

## Integração anterior com FormSubmit e Make

## Fluxo preparado

O POST nativo continua indo ao FormSubmit, com o CAPTCHA padrão e o honeypot
`_honey` preservados. O campo `_webhook` solicita o encaminhamento ao Make;
não há uma segunda requisição do navegador ao Make. O e-mail continua sob
responsabilidade do FormSubmit. Uma linha na planilha não comprova entrega do e-mail.

O webhook só é incluído nos builds de produção; `pnpm dev` não inclui esse campo.
Prévias de um build de produção incluem o webhook: não enviar testes sem coordenação.
`source_page` contém somente o caminho da página, sem a query string.

Com JavaScript ativo, o evento `formdata` reúne os serviços selecionados em um
único campo `services` antes do POST. Exemplo: `Som, Luz, DJ corporativo`.
Isso evita que o provedor retenha apenas o último checkbox de mesmo nome.
Sem JavaScript, os campos repetidos continuam dependendo do tratamento do provedor.

## Make: ajustes obrigatórios antes de publicar

1. Manter o cenário desativado até revisar o mapeamento.
2. No módulo Google Sheets / Add a Row, usar **Value input option: Raw**.
   Não usar `User entered` para conteúdo de visitantes: mensagens como `=1+1`
   devem ser armazenadas literalmente, nunca interpretadas como fórmula.
3. Para Data de recebimento, usar
   `formatDate(now; "DD/MM/YYYY HH:mm:ss"; "America/Sao_Paulo")`.
   Com Raw, essa coluna contém texto formatado, não uma data numérica nativa.
4. O envio real do FormSubmit contém `form_data` como texto JSON. Entre Webhooks
   e Sheets, usar JSON / Parse JSON com `1.form_data` como entrada. Para Data do
   evento, usar `formatDate(parseDate(3.date; "YYYY-MM-DD"); "DD/MM/YYYY")`.
   Confirmar que `1` é Webhooks e `3` é Parse JSON. Com Raw, armazenar como texto.
5. Preservar o telefone como texto. Origem deve ser o valor fixo `Formulário`,
   e o status inicial deve ser o valor fixo `Novo`.
6. Nome, telefone, e-mail, serviço e cidade recebem, respectivamente,
   `3.name`, `3.phone`, `3.email`, `3.services` e `3.location`, vindos do Parse JSON.
7. Antes do Sheets, filtrar o formato e os limites esperados: nome não vazio
   até 120 caracteres; telefone não vazio até 30; e-mail opcional até 200;
   local não vazio até 160; data válida em YYYY-MM-DD; serviço pertencente às
   opções do formulário. O campo `services` é um texto com os nomes selecionados
   separados por vírgula; validar cada opção, não apenas o texto completo.
   Não confiar apenas na validação do navegador.
8. Configurar notificação de falhas do cenário e revisar a retenção do
   histórico do Make e o acesso à planilha com os responsáveis.

## Limites de segurança

O endereço `_webhook` é visível no HTML público. Não é segredo nem prova de que
uma chamada veio do FormSubmit. Não colocar credenciais do Google ou chaves de
API nesse campo. Filtros de campos reduzem entradas inválidas, mas não autenticam
a origem de uma chamada. Se houver abuso, será necessário um recebimento
autenticado/controlado no servidor ou um conector com autenticação verificada.
Os filtros e a gravação Raw dependem da configuração externa do Make: o código
do site não consegue garantir esses controles.

Não registrar cliques de WhatsApp como contatos recebidos. Com o WhatsApp comum,
os contatos confirmados são cadastrados manualmente na planilha.

## Verificação de publicação

- [ ] Conferir Raw com um dado fictício começando com `=` e telefone com zeros.
- [ ] Conferir datas e hora de São Paulo.
- [ ] Ativar o cenário imediatamente antes do teste coordenado de produção.
- [ ] Publicar o site; enviar um pedido identificado como teste, com CAPTCHA.
- [ ] Confirmar e-mail na caixa destinatária e uma linha correta na planilha.
- [ ] Testar múltiplos serviços e verificar ausência de duplicação.
- [ ] Excluir as linhas de teste e confirmar acompanhamento de falhas.

O teste manual do webhook com PowerShell valida Make → Sheets, não a integração
FormSubmit → Make nem a entrega do e-mail. Até a conclusão dos itens acima, a
integração está preparada, não validada de ponta a ponta.

## Referências

- [Webhook do FormSubmit](https://formsubmit.co/documentation).
- [Google Sheets no Make](https://apps.make.com/google-sheets).
- [RAW e USER_ENTERED na API do Sheets](https://developers.google.com/workspace/sheets/api/reference/rest/v4/ValueInputOption).
