# Oficina PDF

Conversor e editor de PDF que roda **inteiro no navegador**. Nenhum arquivo é enviado para servidor (só a ferramenta Traduzir manda as frases traduzidas ao Google Tradutor).

**Site:** https://ronaldlefundes.github.io/Oficina-PDF/

## Ferramentas

**Converter para PDF**
- Imagens (JPG, PNG, WEBP, GIF, BMP, SVG)
- Word (.docx): mantém fontes, cores, tabelas, imagens, cabeçalho e rodapé
- Excel (.xlsx, .xls, .ods, .csv): mantém cores, fontes, bordas, mesclagens, larguras e imagens
- PowerPoint (.pptx)
- Power BI (capturas de tela e PDFs exportados num relatório só)
- Vários formatos juntos

**Converter de PDF**
- PDF para Word (texto editável, com tabelas, ou páginas como imagem)
- PDF para Excel (uma aba por página, números reconhecidos)
- PDF para PowerPoint
- PDF para imagens (JPG/PNG, até 300 dpi)
- PDF para texto

**Traduzir**
- Traduzir PDF: leitor com o mecanismo do TraduzAi. Pare o mouse sobre uma palavra, toque nela ou selecione um trecho: a tradução leva em conta a frase inteira ("bank" vira *margem* em "the bank of the river" e *banco* em "went to the bank"), com a frase traduzida e os outros sentidos da palavra

**Organizar**
- Juntar PDFs
- Organizar páginas: arrastar, girar, duplicar, apagar, inserir página em branco
- Dividir e extrair (`1-3, 5, 8-10`, a cada N páginas ou uma por arquivo)
- Girar
- Recortar margens (automático ou em mm)

**Editar e assinar**
- Editar PDF: texto, imagem, ✓ e ×, data, destaque, apagar (branco), tarja preta com remoção real do texto, retângulo e linha
- Assinar: desenhar, digitar ou enviar imagem; assinaturas ficam salvas no navegador
- Preencher formulário (campos de texto, caixas, listas), com opção de travar as respostas
- Marca d'água (texto ou imagem)
- Numerar páginas

**Segurança**
- Proteger com senha (AES-256 e permissões)
- Desbloquear

**Otimizar**
- Comprimir
- OCR em português: PDF escaneado vira PDF pesquisável e .txt
- Propriedades (título, autor, assunto, palavras-chave)

## Limitações

- Word, Excel e PowerPoint viram **imagem** em cada página do PDF. Em Word e Excel há uma camada de texto invisível, então dá para pesquisar e copiar.
- O .docx não guarda onde cada página termina: a quebra de páginas pode ser um pouco diferente da do Word.
- No Excel, gráficos não são desenhados. Planilhas .xls, .ods e .csv saem sem formatação.
- No PowerPoint, gráficos, SmartArt e animações não são desenhados.
- `.doc` e `.ppt` antigos não são lidos: salve como `.docx`/`.pptx`.
- PDF para Word/Excel/PowerPoint funciona com PDFs que têm texto. Para escaneados, passe antes no OCR.
- O OCR baixa ~5 MB na primeira vez e é mais lento em PDFs grandes.
- A tradução usa o endpoint gratuito e não oficial do Google Tradutor, que pode limitar muitos pedidos seguidos; nesse caso tenta o MyMemory e, dentro do claude.ai, o Claude.

## Publicar no GitHub Pages

1. No repositório: **Settings › Pages › Build and deployment › Source: Deploy from a branch**, branch `main`, pasta `/ (root)`.
2. Em um ou dois minutos o site fica em https://ronaldlefundes.github.io/Oficina-PDF/

Não tem etapa de build: é HTML, CSS e JavaScript puro.

## Rodar localmente

```bash
python3 -m http.server 8000
```

E acesse `http://localhost:8000`.

## Estrutura

| Arquivo | Função |
| --- | --- |
| `index.html` | Página |
| `style.css` | Visual |
| `app.js` | Base, navegação e conversões para PDF |
| `pptx.js` | Leitura e desenho dos slides do PowerPoint |
| `tools-pdf.js` | Ferramentas de PDF |
| `editor.js` | Editor, assinatura e formulários |
| `lib/` | Bibliotecas de código aberto (cópias locais) |

## Bibliotecas

[pdf-lib (fork @cantoo)](https://github.com/cantoo-scribe/pdf-lib) (MIT), [PDF.js](https://github.com/mozilla/pdf.js) (Apache 2.0), [docx-preview](https://github.com/VolodymyrBaydalka/docxjs) (Apache 2.0), [ExcelJS](https://github.com/exceljs/exceljs) (MIT), [SheetJS Community Edition](https://github.com/SheetJS/sheetjs) (Apache 2.0), [JSZip](https://github.com/Stuk/jszip) (MIT/GPLv3), [html2canvas](https://github.com/niklasvh/html2canvas) (MIT), [PptxGenJS](https://github.com/gitbrent/PptxGenJS) (MIT), [Tesseract.js](https://github.com/naptha/tesseract.js) (Apache 2.0).
