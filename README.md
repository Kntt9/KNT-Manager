[![KNT Manager · Suas contas Roblox em um só painel](site/brand.png)](https://kntt9.github.io/KNT-Manager/)

<p align="center">
  <a href="https://github.com/Kntt9/KNT-Manager/releases/latest/download/KNT-Manager-setup.exe"><img alt="Baixar instalador para Windows" src="https://img.shields.io/badge/Windows_x64-Instalador-83d3ff?style=for-the-badge&labelColor=152334"></a>
  <a href="https://github.com/Kntt9/KNT-Manager/releases/latest/download/KNT-Manager.exe"><img alt="Baixar executável portátil" src="https://img.shields.io/badge/Windows_x64-Port%C3%A1til-98e7ce?style=for-the-badge&labelColor=152334"></a>
</p>

<p align="center">
  <a href="https://kntt9.github.io/KNT-Manager/">Site</a> ·
  <a href="https://github.com/Kntt9/KNT-Manager/releases/latest">Última versão</a> ·
  <a href="CHANGELOG.md">Novidades</a> ·
  <a href="https://github.com/Kntt9/KNT-Manager/issues/new/choose">Reportar problema</a> ·
  <a href="https://discord.gg/t5xCeydZPN">Discord</a>
</p>

O **KNT Manager** é um aplicativo para Windows que reúne suas contas do Roblox em uma só janela. Você pode abrir um grupo no mesmo jogo, definir um destino diferente para cada conta e acompanhar a duração de cada sessão.

![Grade de contas com categorias, notas, duração da sessão e atalhos de grupos](site/screenshots/accounts.png)

*Interface da branch principal com dados fictícios. Consulte as [notas de versão](CHANGELOG.md) para ver quais mudanças já estão disponíveis no instalador.*

## Primeiros passos

Você precisa do Windows 10 ou 11 de 64 bits, do WebView2 e do Roblox instalado.

1. **Escolha o download.** Use o instalador para criar os atalhos do aplicativo ou execute a versão portátil diretamente.
2. **Adicione uma conta.** Abra **Contas → Adicionar conta** e conclua o login na janela do Roblox.
3. **Escolha um destino.** Em **Definir jogo**, selecione um título ou cole um link. Com o destino vazio, a conta abre no início do Roblox.
4. **Clique em Iniciar.** Acompanhe as janelas abertas no **Painel**. Para iniciar várias contas juntas, crie um grupo em **Grupos**.

Para atualizar manualmente, faça um backup e baixe o arquivo da nova versão. Os hashes de verificação ficam em [SHA256.txt](https://github.com/Kntt9/KNT-Manager/releases/latest/download/SHA256.txt).

## Por dentro do app

| [Painel](site/screenshots/dashboard.png) | [Grupos](site/screenshots/packages.png) |
| --- | --- |
| ![Painel de sessões](site/screenshots/dashboard.png) | ![Membros e destinos do grupo](site/screenshots/packages.png) |
| Veja o jogo, o tempo e, no Windows, o consumo de CPU e RAM de cada sessão. | Organize os membros e escolha entre um destino compartilhado e os jogos de cada conta. |
| **[Mixer](site/screenshots/mixer.png)** | **[Temas](site/screenshots/themes.png)** |
| ![Controles numéricos do Mixer](site/screenshots/mixer.png) | ![Galeria de temas](site/screenshots/themes.png) |
| Digite valores exatos para o limite de FPS, a qualidade gráfica e o volume. | Escolha um dos 12 temas ou personalize as cores e a imagem de fundo. |

## Dados e backups

O aplicativo salva os dados em `%APPDATA%\multiroblox`, inclusive na versão portátil. As senhas e os cookies das contas salvas ficam criptografados em disco. A autenticação usa os serviços do Roblox. O acompanhamento pelo Discord é opcional.

A demonstração web e os dados temporários do gerador usam `localStorage`. Use dados fictícios na demonstração. Ao abrir uma issue, oculte credenciais, cookies, links privados e dados pessoais das capturas.

<details>
<summary><strong>Compilar e testar no Windows</strong></summary>

Use Rust estável com a ferramenta MSVC, Visual Studio Build Tools com C++, Windows SDK, compilador C# do .NET Framework e Node.js 22 ou superior.

Execute `build.bat` na raiz do projeto para gerar `dist\KNT-Manager.exe`. O executável incorpora a interface durante a compilação.

Para testar a interface, execute os comandos abaixo e acesse [localhost:4173](http://localhost:4173). A demonstração simula a abertura das janelas.

```powershell
npm test
npm run web:build
npm run web:serve
```

Para verificar o backend, compile o auxiliar C# antes do Rust.

```powershell
& "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /optimize+ /platform:x64 /target:exe /r:System.Drawing.dll /out:src-tauri\resources\RobloxNative.exe src-tauri\resources\RobloxNative.cs
cargo check --locked --all-targets --manifest-path src-tauri/Cargo.toml
cargo test --locked --lib --manifest-path src-tauri/Cargo.toml
```

Edite a interface em [src](src/) e gere a cópia de [web](web/) com `npm run web:build`. O backend fica em [src-tauri](src-tauri/), e o GitHub Pages publica [site](site/).

[Verificações no GitHub Actions](https://github.com/Kntt9/KNT-Manager/actions/workflows/check.yml) · [Guias técnicos](docs/) · [Política de requisições](src-tauri/src/request_policy.rs)

</details>

<details>
<summary><strong>English • Download and setup</strong></summary>

KNT Manager is a Windows desktop app for organizing Roblox accounts, launching groups and monitoring sessions. Choose the [installer](https://github.com/Kntt9/KNT-Manager/releases/latest/download/KNT-Manager-setup.exe) or [portable build](https://github.com/Kntt9/KNT-Manager/releases/latest/download/KNT-Manager.exe) for Windows 10 or 11 x64. Install Roblox and WebView2, then open **Accounts → Add account** and sign in through Roblox. Use **Set game** to assign a destination and **Start** to launch the account.

Back up your data before updating manually. Both builds use `%APPDATA%\multiroblox`. Use sample data in the browser demo, which stores information in plain local storage.

</details>

## Projeto e licença

Mantido por [Kntt9](https://github.com/Kntt9) a partir do [MultiRoblox](https://github.com/PookiePepelsss/MultiRoblox-RAM), com créditos a **pookiepepelss** e **xern**. Projeto independente, sem vínculo com a Roblox Corporation. Use o aplicativo de acordo com as regras do Roblox e de cada experiência.

[Licença MIT](LICENSE)
