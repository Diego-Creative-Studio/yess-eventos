# Formulário de contato para qualquer site

Este guia mostra como receber mensagens, salvar uma cópia no Google Sheets e avisar a equipe por e-mail. O exemplo usa HTML e JavaScript no navegador e um Cloudflare Worker em TypeScript no servidor. O site pode continuar na hospedagem atual se ela permitir encaminhar a rota do formulário ao Worker.

## Como funciona

1. O visitante preenche o formulário. O Cloudflare Turnstile gera um token de verificação.
2. O navegador envia os campos e o token para `POST /api/contato` no domínio da própria página.
3. O Worker confere origem, tamanho, campos e token. Em seguida, usa uma conta de serviço do Google para adicionar uma linha à planilha.
4. Após confirmar a gravação, o Worker envia o aviso por Cloudflare Email Sending. Quem clicar em **Responder** encontrará o endereço do visitante.
5. A página confirma o registro. Se apenas o e-mail falhar, a linha continua salva. Veja o diagnóstico no fim do guia.

**Antes de começar**, tenha acesso à conta Cloudflare, ao DNS do domínio e a um projeto do Google Cloud com permissão para criar uma conta de serviço. Os comandos usam Node.js e pnpm. Os nomes de arquivos e variáveis são sugestões para implementar o fluxo no seu projeto.

**Custo do e-mail.** O [plano Workers Free](https://developers.cloudflare.com/email-service/platform/pricing/) permite enviar gratuitamente para os destinos verificados na conta. Uma confirmação automática para endereços arbitrários de visitantes exigiria outro plano ou provedor. Considere também as cotas dos serviços e o custo do domínio.

## 1. Definir onde a API vai rodar

Reserve `POST /api/contato` na mesma origem do formulário. Se o site já usa Workers, adicione a rota ao handler existente. Caso contrário, crie um Worker exclusivo para esse caminho. O restante do site pode continuar no servidor atual. O passo 7 detalha o roteamento.

Em uma pasta nova para o Worker, execute `pnpm init` e `pnpm add -D wrangler`. Crie `src/worker.ts` para o handler e `wrangler.json` para a configuração do passo 5. No frontend, mantenha o formulário do próprio site e adapte os campos do passo 3.

## 2. Criar a planilha e liberar a gravação

1. No [Google Cloud](https://console.cloud.google.com/), selecione ou crie o projeto do cliente. Em **APIs e serviços → Biblioteca**, procure **Google Sheets API** e ative.
2. Em **IAM e administrador → Contas de serviço**, crie uma conta exclusiva para o formulário. Para esse uso, deixe os papéis gerais do projeto em branco.
3. Abra essa conta em **Chaves → Adicionar chave → Criar nova chave → JSON**. Guarde o arquivo fora do repositório. Se a organização bloquear chaves, combine a autenticação com o administrador antes de prosseguir. [Guia do Google](https://developers.google.com/workspace/guides/create-credentials)
4. Crie uma planilha privada, nomeie a aba exatamente `Contatos` e cole a linha abaixo em A1. As colunas estão separadas por tabulações.
5. Em **Compartilhar**, adicione como **Editor** o endereço `client_email` do JSON. Compartilhe somente a planilha necessária.
6. Da URL `https://docs.google.com/spreadsheets/d/ID_DA_PLANILHA/edit#gid=0`, copie apenas `ID_DA_PLANILHA` para `CONTACT_SHEET_ID`.

```text
Recebido em	Nome	Telefone	E-mail	Mensagem	Página	Status
```

O Worker chama [values.append](https://developers.google.com/workspace/sheets/api/reference/rest/v4/spreadsheets.values/append) em `'Contatos'!A:G`. O modo `RAW` preserva texto e evita interpretar a mensagem como fórmula. A data usa o fuso `America/Sao_Paulo`. A ordem do array enviado define a coluna de cada valor.

### Autenticação e gravação no Worker

Leia `client_email` e `private_key` de `JSON.parse(env.CONTACT_SHEETS_CREDENTIALS)`. Siga o [fluxo OAuth 2.0 para contas de serviço](https://developers.google.com/identity/protocols/oauth2/service-account#authorizingrequests).

1. Assine um JWT com RS256 usando a chave privada PKCS#8. Use `iss = client_email`, `scope = https://www.googleapis.com/auth/spreadsheets`, `aud = https://oauth2.googleapis.com/token`, `iat` em segundos Unix e `exp = iat + 300`.
2. Envie um POST para a URL de `aud` com `URLSearchParams` contendo `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer` e `assertion` com o JWT assinado. Extraia `access_token` após conferir o status.
3. Use o token para gravar a linha. No trecho abaixo, `c` contém os campos já validados pelo Worker.

```ts
const range = encodeURIComponent("'Contatos'!A:G")
const url = `https://sheets.googleapis.com/v4/spreadsheets/${env.CONTACT_SHEET_ID}/values/${range}:append?valueInputOption=RAW&insertDataOption=INSERT_ROWS`
const received = new Date().toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })
const response = await fetch(url, {
	method: 'POST',
	headers: { Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' },
	body: JSON.stringify({
		values: [[received, c.name, c.phone || '', c.email, c.message, c.source_page, 'Novo']],
	}),
})
if (!response.ok) throw new Error('GoogleSheetsError')
const { updates } = (await response.json()) as { updates?: { updatedRows?: number } }
if (updates?.updatedRows !== 1) throw new Error('UnconfirmedWrite')
```

## 3. Configurar o Turnstile

1. No painel da Cloudflare, abra **Turnstile**, crie um widget gerenciado e cadastre os hostnames que realmente servirão o formulário, incluindo o de homologação se houver.
2. Substitua `SUA_CHAVE_PUBLICA` no trecho abaixo pela **site key**. Guarde a **secret key** para o Worker. Use o par do mesmo widget. O exemplo usa chaves públicas de teste apenas em desenvolvimento.
3. No formulário, carregue `https://challenges.cloudflare.com/turnstile/v0/api.js` uma vez e inclua o widget dentro do form com `data-action="contact"`. O script preenche `cf-turnstile-response`. Se houver CSP, permita o domínio do Turnstile em scripts e frames.
4. O Worker consulta [Siteverify](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/) e em produção confere sucesso, ação e hostname. O token dura até cinco minutos e é de uso único. Renove o widget depois de cada tentativa enviada.

### Ligar um formulário existente

Inclua o widget no formulário e carregue a biblioteca uma vez por página. O atributo `name` de cada campo deve seguir a tabela abaixo.

```html
<div class="cf-turnstile" data-sitekey="SUA_CHAVE_PUBLICA" data-action="contact"></div>
<script src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>
```

No evento `submit`, use `event.preventDefault()` e envie os dados do formulário. O trecho assume campos de texto e um único widget.

```js
const body = new URLSearchParams(new FormData(form))
body.set('source_page', location.pathname)
const response = await fetch('/api/contato', { method: 'POST', body })
const result = await response.json()
```

Trate falhas de rede, limpe o formulário apenas após confirmar `response.ok && result.success` e execute `window.turnstile?.reset()` em `finally`.

| Nome enviado            | Regra do exemplo                                                                 |
| ----------------------- | -------------------------------------------------------------------------------- |
| `name`                  | Nome obrigatório, até 120 caracteres.                                            |
| `email`                 | E-mail obrigatório, até 200 caracteres.                                          |
| `phone`                 | Opcional, de 8 a 15 dígitos quando preenchido, até 30 caracteres com formatação. |
| `message`               | Mensagem obrigatória, até 3.000 caracteres.                                      |
| `source_page`           | Caminho de origem, como `/contato/`, sem parâmetros.                             |
| `_honey`                | Campo antispam que deve ficar vazio.                                             |
| `cf-turnstile-response` | Token fornecido pelo widget dentro do formulário.                                |

O envio usa `fetch` com `URLSearchParams`, que define o formato `application/x-www-form-urlencoded`. O Worker limita o corpo a 64.000 bytes. Espere a resposta antes de liberar outro envio. Exiba `message` com `textContent` e preserve os campos se ocorrer um erro.

**Para acrescentar um campo**, inclua o input, valide no servidor e ajuste a linha do Sheets, o cabeçalho, o intervalo e o corpo do e-mail. Revise o aviso de privacidade e restrinja o acesso aos dados.

## 4. Preparar o e-mail profissional

1. Na conta do domínio, abra **Email Service → Email Sending**. Configure o [domínio de envio](https://developers.cloudflare.com/email-service/get-started/send-emails/), aplique os registros DNS indicados e aguarde a validação. Preserve os registros de recebimento do provedor atual.
2. Em [Destination Addresses](https://developers.cloudflare.com/email-service/configuration/destination-addresses/), adicione cada caixa final autorizada a receber mensagens. Cada responsável precisa abrir o link recebido. Confira se todas aparecem verificadas.
3. Troque `contato@example.com` no `wrangler.json` e no `from.email` do Worker pelo mesmo remetente do domínio configurado. Personalize nome e assunto.
4. Em `CONTACT_EMAIL_RECIPIENTS`, informe as caixas finais verificadas, separadas por vírgula, por exemplo `vendas@example.net,equipe@example.org`. Substitua os exemplos. Todos aparecem em **Para** e recebem os dados do visitante. Retire o desenvolvedor após os testes se ele não precisar manter acesso.

| Campo          | Função                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------ |
| De             | `Contato do site <contato@example.com>` com o domínio do projeto.                          |
| Para           | Caixas verificadas do secret. Alterar uma regra de encaminhamento não atualiza essa lista. |
| Responder para | Endereço informado pelo visitante.                                                         |
| Email Routing  | Opcional. Encaminha mensagens que alguém escrever diretamente para o endereço público.     |

**Atenção ao alias.** Verificar a caixa que recebe um encaminhamento não verifica automaticamente o endereço público. Coloque as caixas verificadas diretamente no secret. O Routing por si só não cria uma caixa postal nem configura o remetente das respostas manuais da equipe.

## 5. Configurar o Worker e separar as chaves

Para um Worker exclusivo da API, use a configuração abaixo em `wrangler.json`. Escolha um nome exclusivo e defina `account_id` se gerenciar várias contas.

```json
{
	"name": "contato-exemplo",
	"main": "src/worker.ts",
	"compatibility_date": "2026-09-04",
	"send_email": [{ "name": "CONTACT_EMAIL", "allowed_sender_addresses": ["contato@example.com"] }]
}
```

O binding `CONTACT_EMAIL` disponibiliza o método `send` no Worker.

| Nome                         | Onde configurar    | Conteúdo                                                                 |
| ---------------------------- | ------------------ | ------------------------------------------------------------------------ |
| `SUA_CHAVE_PUBLICA`          | HTML ou componente | Substitua pelo valor público do widget.                                  |
| `TURNSTILE_SECRET_KEY`       | Secret do Worker   | Chave privada do mesmo widget.                                           |
| `CONTACT_SHEETS_CREDENTIALS` | Secret do Worker   | JSON da conta de serviço, com pelo menos `client_email` e `private_key`. |
| `CONTACT_SHEET_ID`           | Secret do Worker   | ID da planilha.                                                          |
| `CONTACT_EMAIL_RECIPIENTS`   | Secret do Worker   | Lista de caixas verificadas.                                             |

Para gerar o JSON em uma linha no PowerShell, use o comando abaixo com o caminho do arquivo privado. Cole o resultado diretamente no campo secreto e limpe a área de transferência. Preserve os escapes `\n` da chave privada.

```powershell
Get-Content -Raw -LiteralPath 'C:\seguro\conta.json' | ConvertFrom-Json |
  Select-Object client_email, private_key | ConvertTo-Json -Compress | Set-Clipboard
```

Mantenha o arquivo original, os secrets e as cópias locais fora do Git e dos arquivos públicos. Só a site key é pública. Nunca coloque o JSON do Google no JavaScript do navegador.

### Ordem das operações em `src/worker.ts`

No método `fetch(request, env)`, siga esta sequência.

1. Confira caminho, método POST, origem autorizada e Content-Type. Limite o corpo durante a leitura a 64.000 bytes e valide os campos do passo 3. Rejeite quebras de linha e caracteres de controle no e-mail.
2. Envie a Siteverify um POST com `new URLSearchParams({ secret: env.TURNSTILE_SECRET_KEY, response: token })`. Extraia `token` do campo `cf-turnstile-response`. Exija `success === true`, ação `contact` e hostname autorizado. Em caso de falha de validação, retorne 403 antes de gravar.
3. Execute a gravação do passo 2. Trate falhas do Google separadamente e registre a etapa, sem dados pessoais ou segredos.
4. Com a linha confirmada, execute o envio abaixo. Os destinatários vêm exclusivamente da configuração do servidor.

```ts
try {
	const to = env.CONTACT_EMAIL_RECIPIENTS.split(',')
		.map((s: string) => s.trim())
		.filter(Boolean)
	await env.CONTACT_EMAIL.send({
		from: { name: 'Contato do site', email: 'contato@example.com' },
		to,
		replyTo: c.email,
		subject: 'Novo contato pelo site',
		text: [c.name, c.email, c.phone, c.message, c.source_page].filter(Boolean).join('\n'),
	})
	return Response.json({ success: true })
} catch {
	console.error('Contact recorded; email notification failed')
	return Response.json({ success: true, code: 'notification_failed' })
}
```

## 6. Publicar em homologação

1. Personalize o nome do Worker em `wrangler.json`. Use o mesmo nome ao criar o Worker de teste no painel da Cloudflare. Mantenha o domínio principal intacto.
2. Abra **Workers & Pages → seu Worker → Settings → Variables and Secrets**. Cadastre os quatro valores indicados como **Secret** no passo 5. Aplique as mudanças. [Documentação dos secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
3. Para homologação, use uma planilha de testes e uma caixa verificada da equipe. Substitua o remetente de exemplo e a chave pública. Autorize o hostname de teste no Turnstile.
4. No diretório do Worker, autentique-se e confira a conta, o nome do Worker e o binding `CONTACT_EMAIL`.

```sh
pnpm exec wrangler login
pnpm exec wrangler whoami
pnpm exec wrangler deploy --dry-run
```

5. Para publicar a API de teste, execute `pnpm exec wrangler deploy`. Configure a rota do passo 7 no domínio de homologação e abra o formulário nesse domínio. Envie uma mensagem identificada como TESTE e faça as verificações do passo 8.

## 7. Integrar ao domínio de produção

**Site existente com DNS na Cloudflare.** Use uma [rota de Worker](https://developers.cloudflare.com/workers/configuration/routing/routes/) restrita ao caminho do formulário. Isso mantém o restante do site na hospedagem atual.

1. Prepare o Worker de produção com nome próprio, os quatro secrets, o domínio de envio e as caixas corretas. Publique o código nele seguindo o passo 6. Confira se o hostname do site passa pelo proxy da Cloudflare.
2. Em **Workers & Pages → seu Worker → Settings → Domains & Routes**, adicione uma **Route** na zona do site, por exemplo `www.example.com/api/contato`. Substitua o domínio pelo real. Se o formulário também funcionar sem `www`, configure a rota correspondente. Use o caminho exato, sem barra final, e verifique se já existe outro Worker responsável por ele.
3. Publique o formulário no site atual. A página e a API devem usar o mesmo protocolo, domínio e porta. No navegador, abra **Rede** e confirme que o POST chega a `/api/contato` sem redirecionamento.
4. Evite associar o domínio inteiro ao Worker exclusivo da API. Para voltar atrás, restaure o formulário anterior e remova somente a rota que você adicionou.

**Site já servido por um Worker.** Integre o tratamento de `/api/contato` ao método `fetch` existente e preserve as demais rotas. Mescle o bloco `send_email`, os secrets e, se usar assets, a prioridade do caminho em `run_worker_first`. Mantenha o diretório de arquivos do site.

**Outra hospedagem.** Se o domínio não usa o proxy da Cloudflare, uma alternativa é configurar um proxy reverso no servidor do site para encaminhar apenas o POST ao Worker. Essa opção exige adaptar o código. Valide o cabeçalho Origin e o hostname do token contra a origem pública autorizada, pois o endereço interno do Worker será diferente. Não desative essas verificações.

**Troca de destinatários.** Verifique primeiro as novas caixas. Em `CONTACT_EMAIL_RECIPIENTS`, escolha **Edit → Rotate**, informe a lista completa e clique em **Deploy**. Confirme a entrega após cada troca.

## 8. Conferir a entrega

- [ ] Envie um teste identificado com telefone, e-mail e uma mensagem fictícia como `=1+1`.
- [ ] Confira uma linha em A:G, horário de São Paulo, status Novo e mensagem como texto literal.
- [ ] Confira cada destinatário, inclusive spam. Abra **Responder** sem enviar para validar o endereço do visitante.
- [ ] Teste sem telefone. Confira também a mensagem ao deixar um campo obrigatório vazio.
- [ ] Em homologação, confirme que um contato válido sem token recebe 403 e não grava.
- [ ] Antes de desativar o fluxo anterior, valide um envio no domínio final e confirme que não há dupla gravação.

## Se algo falhar

| Sintoma                      | Onde verificar                                                                                                                                                                               |
| ---------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 400                          | Leia `message` na resposta do POST. Revise nome, e-mail, mensagem e caminho de origem.                                                                                                       |
| 403                          | Verifique origem, hostname, ação `contact`, par de chaves e token novo.                                                                                                                      |
| 404 ou 415                   | Confira barra final da rota, `run_worker_first` e envio por URLSearchParams.                                                                                                                 |
| 503                          | Confira os quatro secrets e a conexão `CONTACT_EMAIL`.                                                                                                                                       |
| 502                          | Nos logs do Worker, identifique a etapa que falhou. Para erros de gravação, confira API, JSON, permissão de Editor, ID e nome da aba. Confira a planilha antes de repetir após um timeout.   |
| Linha salva e e-mail ausente | Procure `notification_failed` no JSON e `Contact recorded; email notification failed` nos logs. Confira os destinos verificados, o secret ativo, o remetente e **Email Sending → Activity**. |

HTTP 200 pode significar que só a planilha foi atualizada. A interface de produção confirma o contato mesmo se a notificação falhar. Não há reenvio automático nem proteção contra todos os reenvios duplicados. Use a linha salva para acompanhar o contato. Um evento `delivered` indica aceitação pelo servidor de destino, sem garantir a pasta de entrada. Consulte o histórico de Routing apenas para mensagens encaminhadas pelo endereço público.
