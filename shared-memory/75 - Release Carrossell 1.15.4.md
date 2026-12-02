# Release Carrossell 1.15.4

Publicada em 02/12/2026 às 13:34:41, horário de Brasília. Correção pedida pelo usuário depois de um vídeo do app num Mac com a tela na vertical.

## Problema e correção

Quando a barra do topo não cabia numa linha, o sino e o avatar caíam sozinhos para a segunda linha, encostados à esquerda (no Mac, depois dos 86px reservados aos botões da janela). O menu do avatar é ancorado pela direita do botão (`.popover.right`) e cresce para a esquerda, então até 158px dele ficavam fora da janela. Acontecia em tela vertical, com texto maior e até em janelas de 1340 a 1500px com texto em 100% e 110%.

- `8db6a84` agrupa Instagram, busca, sino e avatar num bloco `.top-actions` com `margin-left: auto`. Se a barra quebra, o bloco desce inteiro e continua encostado à direita. O menu da conta ganhou largura máxima igual à da janela menos 24px, considerando o tamanho do texto. Inclui a prova `scripts/avatar-menu-proof.mjs`.
- `8b2d3fd` sobe a versão para 1.15.4.

Mudança visível: quando a barra quebra, Instagram e busca descem junto com o sino e o avatar. Antes eles ficavam na primeira linha.

## Verificação

- `scripts/avatar-menu-proof.mjs` abre o app em Electron no modo Mac e varre larguras de 700 a 1500px com texto em 100%, 110%, 115% e 125% (164 combinações). No código da 1.15.3, o menu saiu da janela em 17 combinações, no pior caso 158px à esquerda, igual ao vídeo. Na 1.15.4, sobram só 3 combinações abaixo de 740px com texto em 125%, em que a barra inteira já ficava mais larga que a janela na versão anterior. Elas estão abaixo da janela mínima do app (960px).
- No Windows, `npm test` registrou 337 testes, 335 aprovados, zero falhas e dois pulados. O build Vite passou.
- O [run 46925709207](https://github.com/Mathpcastro/pacto-desktop/actions/runs/46925709207) concluiu com seis jobs aprovados: prepare-release, Windows, Linux, Mac Apple Silicon, Mac Intel e publish.
- A [release pública](https://github.com/Mathpcastro/pacto-releases/releases/tag/v1.15.4) está marcada como Latest, com 17 arquivos e zero artefatos de Actions. `latest.yml`, `latest-linux.yml` e `latest-mac.yml` indicam 1.15.4. Os links dos Macs, do PACTO-Windows e do Carrossell-Linux.deb responderam HTTP 200. Os SHA-512 do instalador Windows de 227.120.899 bytes e do .deb de 227.719.708 bytes conferem com os feeds.

## O que não foi verificado

- A correção não foi vista num Mac de verdade. A prova simula o modo Mac (`data-platform="mac"`) no Electron do Windows.
- `scripts/ui-phases.mjs` e `scripts/renderer-regression.mjs` falham igual com e sem a mudança. O primeiro ainda espera a tela **Configuração do projeto**, que desde a 1.15.0 vem depois da escolha de provedor. O segundo é bloqueado pelo pedido de licença num perfil novo. Os dois precisam ser atualizados.

## Aviso no app

**Menu da sua conta abre inteiro em telas estreitas**

“Em janelas estreitas ou com texto maior, o menu da sua foto no topo abria cortado. Agora ele fica à direita, junto do sino e da busca, e abre inteiro.”

Aviso `v1-15-4`, versão mínima 1.15.4. Publicação confirmada no [arquivo público de avisos](https://raw.githubusercontent.com/Mathpcastro/pacto-releases/main/notices.json), commit `67274ec`.
