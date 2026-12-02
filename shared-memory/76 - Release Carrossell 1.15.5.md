# Release Carrossell 1.15.5

Publicada em 02/12/2026 às 14:44:12, horário de Brasília. Correção pedida pelo usuário depois que um cliente no Windows mandou pelo Instagram o erro do Piloto automático.

## Problema e correção

O piloto avisava no Telegram: "Não foi possível montar a imagem do card depois de 3 tentativas. Um antivírus pode estar bloqueando a pasta do Carrossell. (ERR_FAILED (-2) loading 'file:///C:/Users/…/AppData/Local/Temp/carrossell-render/<id>.html')", em mais de um horário do mesmo dia. O render gravava cada card como `.html` temporário e abria o arquivo numa janela oculta. No computador do cliente as três tentativas falharam ao abrir o arquivo, na pasta do app e no Temp do sistema. A causa provável é antivírus ou o Windows travando ou apagando o arquivo recém-criado. Não foi confirmada, porque não há acesso ao computador do cliente.

- `99ea8aa`: a página do card vem da memória pelo esquema `carrossell-render://`, registrado como privilegiado no `main.mjs`. As fontes Archivo vão embutidas no HTML como data URL. As duas primeiras tentativas usam a memória; o caminho antigo por arquivo fica como 3ª e 4ª. A mensagem final pede para fechar o Carrossell pela bandeja e abrir de novo. `scripts/autopilot-live-proof.mjs` registra o mesmo esquema.
- `d482c90` sobe a versão para 1.15.5.

## Verificação

- `scripts/render-retry-proof.mjs` (Electron real) passou em tudo. Sem falha, o PNG sai. Com a pasta de arquivos inutilizável, o card sai pela memória sem gravar `.html`. O PDF sai com a fonte Archivo embutida. O card sai na 3ª e na 4ª tentativa depois de falhas forçadas. Com 4 falhas, a mensagem nova aparece. Nenhum temporário sobra.
- `scripts/render-check.mjs`: os 9 cards de modelo (tweet, texto e texto preto, 3 de cada) saíram idênticos pixel a pixel aos da 1.15.3 (PSNR infinito). O "recorte" não roda no perfil de teste porque exige foto do rosto, como antes.
- `npm test`: 337 testes, 335 aprovados, zero falhas, dois pulados. Build Vite aprovado.
- O [run 46934021831](https://github.com/Mathpcastro/pacto-desktop/actions/runs/46934021831) concluiu com seis jobs aprovados.
- A [release pública](https://github.com/Mathpcastro/pacto-releases/releases/tag/v1.15.5) está marcada como Latest, com 17 arquivos e zero artefatos de Actions. `latest.yml`, `latest-linux.yml` e `latest-mac.yml` indicam 1.15.5. Os downloads responderam HTTP 200. Os SHA-512 do instalador Windows de 227.121.449 bytes e do .deb de 228.027.144 bytes conferem com os feeds.

## O que não foi verificado

- Não foi testado no computador do cliente nem com o antivírus dele. Se a falha for outra, como a janela oculta não iniciar, o erro continua, agora com a mensagem nova.
- `autopilot-live-proof.mjs` não rodou porque exige token real do Telegram. O teste isolado do renderizador sem esquema registrado não chegou a executar no Electron desta máquina.

## Aviso no app

**Piloto automático volta a montar as imagens dos cards**

“Corrigimos o erro que impedia alguns computadores de montar a imagem do card. Se um carrossel ficou com erro no Piloto automático, abra o piloto e toque em Retomar.” Botão **Abrir piloto**.

Aviso `v1-15-5`, versão mínima 1.15.5. Publicação confirmada no [arquivo público de avisos](https://raw.githubusercontent.com/Mathpcastro/pacto-releases/main/notices.json), commit `3b17c4a`.
