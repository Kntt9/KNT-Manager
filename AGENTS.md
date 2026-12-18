# KNT Manager

App desktop Windows para gerenciar várias contas Roblox.
Stack: Tauri 2 + Rust (`src-tauri/src`) + JavaScript puro (`src/`) + helper C# (`src-tauri/resources/RobloxNative.cs`).
Responda sempre em português do Brasil.

## Antes de qualquer tarefa
1. Carregue a skill `knt-mapa-do-app` e depois a skill da área (lista abaixo). Se a ferramenta de skills não existir, leia `.opencode/skills/<nome>/SKILL.md`.
2. Rode `npm test` ANTES de editar, para saber se já havia falha. Anote o resultado.

## Como ler o código (importante)
- Arquivos enormes (`src/renderer.js`, `src-tauri/src/native.rs`, `src-tauri/src/roblox_api.rs`): não abra inteiros, mas também NUNCA edite sem contexto. Para cada mudança:
  1. leia a função inteira que vai mudar (do começo ao fim);
  2. busque o nome dela e das variáveis/ids que usa e leia os pontos que a chamam ou dependem dela;
  3. leia o teste da área em `tests/`;
  4. só então edite.
- Use as ferramentas internas de busca e de leitura por intervalo de linhas. No Windows o shell é PowerShell: não assuma `grep`, `sed` ou `head` (use `Select-String` se precisar).
- Se não entendeu para que serve um trecho, investigue mais ou pergunte antes de mudar.
- Antes de usar uma função, variável ou id, confirme que ele existe. Não invente nomes.

## Regras que valem sempre
- Mudanças pequenas, uma tarefa de cada vez. Não refatore nem "melhore" o que não foi pedido.
- Não edite `web/` à mão (exceto `web/bridge.js` e `web/server.mjs`). Edite `src/` e rode `npm run web:build`.
- Texto novo na interface: mesma chave em `src/i18n/pt.js` E `src/i18n/en.js`.
- Terminações de linha: `.js`, `.html` e `.cs` usam CRLF; `.rs` e os testes usam LF. Preserve o estilo de cada arquivo e não reformate o arquivo todo.
- Depois de cada mudança rode `npm test`. Para cada bug corrigido, adicione um teste.
- Não mude o formato dos dados em `%APPDATA%\multiroblox` sem migração. Campos novos de config: `#[serde(default)]` no Rust.
- Nunca coloque cookies, senhas, chaves ou tokens em logs, testes ou commits.
- Não rode `build.bat` (termina com `pause` e trava o terminal); veja `knt-build-test`.
- Não faça commit, push nem apague arquivos sem o usuário pedir. Não mexa em `dist/` nem nos `.exe`.
- Se algo não puder ser testado aqui (Roblox aberto, janelas reais), diga isso e explique como o usuário testa na mão.

## Skills
- `knt-mapa-do-app`: abas, seções do `renderer.js` e onde achar cada recurso (comece por aqui).
- `knt-build-test`: compilar e testar (ordem C# -> Rust).
- `knt-mudanca-segura`: checklist de edição.
- `knt-interface-temas-i18n`: visual, temas, textos pt/en, modais, botões.
- `knt-contas-grupos-servidores`: contas, grupos, lançar em jogo, servidores.
- `knt-processos-lancamento`: processos do Roblox, helper C#, desempenho.
- `knt-auto-layout`: organizar janelas (tile/untile).
- `knt-backend-rust-comandos`: criar/alterar comandos Rust e ligar à interface.
- `knt-geradores-tracking`: gerador de contas, tracking/Discord, exploits, update.
- `knt-dados-seguros`: armazenamento, criptografia, backup, rede.

## Agentes
- `knt-dev`: principal, para corrigir bugs e fazer melhorias.
- `knt-revisor`: revisa o `git diff` (só leitura) antes de você aceitar.

## Validação visual
Botões, alinhamento, modais: `npm run web:build`, depois `npm run web:serve` e abrir http://localhost:4173. A demo simula Roblox e janelas; lógica de processos/janelas só se testa no app desktop.
