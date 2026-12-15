# Sincronização e transferência do Neon

O primeiro GET de `/api/dados` devolve o estado completo, sua versão e um resumo MD5 por chave. A leitura seguinte usa `POST /api/dados?acao=sincronizar` com esses resumos. Essa ação é somente leitura e exige a mesma autenticação da API de dados.

O Postgres compara os resumos dentro do banco e retorna somente os valores diferentes, as chaves removidas e o mapa atual de resumos. Valores, versão e exclusões são lidos no mesmo snapshot SQL. Uma chave representa um bloco de dados do aplicativo: se ela contiver uma lista, a lista alterada ainda viaja inteira. O resumo identifica conteúdo; não substitui autenticação nem é usado como proteção criptográfica.

O cliente mantém os valores inalterados em memória, protege alterações pendentes e descarta respostas anteriores a gravações concluídas. Consultas simultâneas de foco e visibilidade compartilham o mesmo pedido. Um aviso recebido durante uma consulta agenda outra leitura para não perder uma mudança.

A confirmação de gravação inclui os resumos dos valores salvos, calculados no servidor sem consultar o banco novamente. Assim, o dispositivo que acabou de salvar não precisa baixar o próprio conteúdo outra vez ao receber o aviso WebSocket.

Clientes novos anunciam `incremental: true` na autenticação WebSocket. O servidor envia `dados-alterados` sem ler todo o banco por conexão. Clientes antigos continuam recebendo o formato completo, com checagem prévia de versão. As mensagens do WhatsApp mantêm seu protocolo.

## Publicação

Não há migração de tabelas. Publicar primeiro a API e atualizar a ponte/gateway e o aplicativo para ativar o fluxo completo. O cliente só usa a leitura incremental quando o GET inicial fornece resumos, mantendo compatibilidade com uma API antiga. Um aplicativo que já estava aberto precisa ser recarregado para adotar o protocolo novo.

Esta alteração não recupera a franquia mensal já consumida nem libera um projeto suspenso. O plano Free permanece como está. A redução real deve ser acompanhada no painel do Neon após a liberação e a atualização dos clientes. A comparação de resumos usa CPU no banco; o intervalo HTTP de segurança permanece em 15 minutos, além de eventos e foco.

## Validação

`node --test scripts/sincronia.test.mjs` verifica aplicação incremental, exclusões, edições concorrentes, restauração, isolamento de sessões, autenticação da rota e mensagens WebSocket/WhatsApp.

O teste SQL opcional usa somente um contêiner local descartável chamado `kyro-sync-test`. Ele não lê `.env.local` nem acessa o Neon:

```powershell
docker run --rm -d --name kyro-sync-test -e POSTGRES_PASSWORD=kyro-local-test postgres:18
$env:KYRO_TEST_POSTGRES_CONTAINER = 'kyro-sync-test'
node --test scripts/sincronia.test.mjs
docker stop kyro-sync-test
Remove-Item Env:KYRO_TEST_POSTGRES_CONTAINER
```

O cenário SQL contém um valor inalterado de 1 MB e confirma que a resposta de atualização de outro valor fica abaixo de 1 KB, incluindo metadados. Isso é uma medição do cenário de teste, não uma estimativa percentual do consumo mensal de produção.
