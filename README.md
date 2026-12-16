# Oficina PDF

Conversor e editor de PDF que roda **inteiro no navegador**. Nenhum arquivo é enviado para servidor: tudo é processado no computador de quem usa.

## O que faz

**Converter para PDF**
- Imagens (JPG, PNG, WEBP, GIF, BMP, SVG): várias imagens num PDF, com tamanho de página, orientação e margem
- Word (.docx)
- Excel (.xlsx, .xls, .ods, .csv): cada aba começa numa página nova, com paisagem automática para tabelas largas
- PowerPoint (.pptx): um slide por página, com fundos, formas, textos, marcadores, imagens e tabelas
- Power BI: junta capturas de tela e PDFs exportados num relatório só (arquivos .pbix só abrem no próprio Power BI)
- Vários formatos misturados num PDF só ou um PDF por arquivo

**Editar PDF**
- Juntar PDFs
- Organizar páginas: reordenar, girar e apagar, com miniaturas
- Dividir e extrair páginas (`1-3, 5, 8-10`)
- Comprimir
- PDF para imagens (JPG/PNG, com .zip)
- Marca d'água
- Numerar páginas

## Limitações

- Word, Excel e PowerPoint viram **imagem** em cada página do PDF: o visual fica próximo do original, mas o texto não fica selecionável e fontes ou layouts muito elaborados podem mudar.
- No PowerPoint, gráficos, SmartArt e animações não são desenhados (aparece uma caixa no lugar).
- Formatos antigos `.doc` e `.ppt` não são lidos: salve como `.docx`/`.pptx` antes.
- PDFs protegidos por senha não são suportados.

## Publicar no GitHub Pages

1. Crie um repositório no GitHub e envie estes arquivos.
2. No repositório: **Settings › Pages › Build and deployment › Source: Deploy from a branch**, branch `main`, pasta `/ (root)`.
3. Em um ou dois minutos o site fica em `https://SEU-USUARIO.github.io/NOME-DO-REPOSITORIO/`.

Não tem etapa de build: é HTML, CSS e JavaScript puro.

## Rodar localmente

Abra um servidor na pasta (abrir o `index.html` direto pelo arquivo não funciona por causa dos scripts):

```bash
python3 -m http.server 8000
```

E acesse `http://localhost:8000`.

## Estrutura

| Arquivo | Função |
| --- | --- |
| `index.html` | Página |
| `style.css` | Visual |
| `app.js` | Ferramentas, conversões e edição de PDF |
| `pptx.js` | Leitura e desenho dos slides do PowerPoint |
| `lib/` | Bibliotecas de código aberto (cópias locais) |

## Bibliotecas

[pdf-lib](https://github.com/Hopding/pdf-lib) (MIT), [PDF.js](https://github.com/mozilla/pdf.js) (Apache 2.0), [mammoth.js](https://github.com/mwilliamson/mammoth.js) (BSD-2), [SheetJS Community Edition](https://github.com/SheetJS/sheetjs) (Apache 2.0), [JSZip](https://github.com/Stuk/jszip) (MIT/GPLv3), [html2canvas](https://github.com/niklasvh/html2canvas) (MIT).
