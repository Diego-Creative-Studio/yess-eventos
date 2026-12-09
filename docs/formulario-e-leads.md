# Formulário e controle de contatos

## Fluxo com Cloudflare Turnstile

O formulário envia o pedido para `POST /api/orcamento`. O Worker `website` valida
os campos e o token do Turnstile antes de chamar o webhook do cenário
[YESS - Pedidos de orçamento (Turnstile)](https://us2.make.com/3530931/scenarios/7379712).
O cenário grava na planilha Yess Eventos, envia pelo Gmail para
`contato@yessproducoes.com.br` e então confirma o envio ao Worker.

Configure `TURNSTILE_SECRET_KEY` e `QUOTE_MAKE_WEBHOOK_URL` como segredos do
Worker. Use a chave pública de teste em `PUBLIC_QUOTE_TURNSTILE_SITE_KEY` apenas
em desenvolvimento. Um teste que acione o cenário ativo cria uma linha e
envia e-mail, então identifique o pedido como teste.

As instruções abaixo descrevem a integração anterior com FormSubmit.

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
