# Inkstone

Inkstone 是本地运行的手写推理与排版引擎。输入 JSON，指定每段文字和公式在纸面上的位置。引擎生成笔画，按墨迹的实际宽度换行，将结果写到空白页或已有 PDF 上。可以用命令行，也可以通过 MCP 的标准输入输出接口调用。

本仓库只提供推理代码。生成笔迹需要另行准备兼容的模型。仓库不含训练数据、权重、个人字形、采样纸或生成稿件。没有模型时仍可运行测试、查看工具定义和检查文稿格式。

## 安装和测试

使用 Node.js 22 或更高版本。在仓库根目录运行以下命令。

```sh
npm ci --ignore-scripts
npm test
node bin/inkstone.mjs models
```

基础测试使用临时目录和程序生成的几何图形。新的空数据目录中，`models` 返回空列表。此时调用手写推理会返回 `NO_MODEL`。

读取 PDF 底版、生成 PDF 或 PNG、导入补字纸还需要 Python 3 和 PyMuPDF。可以在独立虚拟环境中安装。

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r requirements.txt
export INKSTONE_PYTHON="$PWD/.venv/bin/python"
```

## 加载本地模型

将模型与生成的文档放在源码目录之外。下面以本机的 `demo` 模型为例，目录名必须与 `profile.json` 的 `id` 相同。

```text
inkstone-data/
└── profiles/
    └── demo/
        ├── profile.json
        ├── index.json
        └── weights.bin
```

`profile.json` 的 `version` 为 1，`format` 为 `core` 或 `compat`，`files` 记录各数据文件的 SHA-256。`index.json` 提供字符列表和张量偏移表，`weights.bin` 保存对应的 Float32 权重。`compat` 模型还需要 `structure.json` 和 `variants.json`。模型可以单独携带 `samples.json.gz`。请保留模型所附的许可文件。其他架构的权重不能直接替换这些文件。

```sh
export INKSTONE_HOME="$HOME/inkstone-data"
export INKSTONE_MODEL="demo"
node bin/inkstone.mjs models
node bin/inkstone.mjs preflight examples/math.json
node bin/inkstone.mjs render examples/math.json -o exports/math.svg
node bin/inkstone.mjs render examples/math.json -o exports/math.pdf
```

若未设置目录，程序在仓库的同级目录 `inkstone-data` 中查找数据。未指定模型名时，优先使用当前进程已加载的模型，再使用 `INKSTONE_MODEL` 或 `default`。输入文稿也可以用 `model` 字段点名模型。

[数学示例](examples/math.json) 需要模型覆盖相应的中文、拉丁字母和数学符号。运行 `npm run test:model` 可以使用指定的本地模型测试公式排版、换行、PDF 合成、MCP 和采样导入。集成测试需要设置 `INKSTONE_MODEL` 并安装 Python 依赖。

## 写一页文稿

```json
{
  "unit": "mm",
  "seed": 17,
  "pages": [
    {
      "page": 1,
      "writes": [
        {
          "id": "line",
          "x": 24,
          "y": 30,
          "size": 5,
          "max_width": 160,
          "text": "若 $f(x)=x^2$，则 $f'(x)=2x$。"
        },
        {
          "id": "equation",
          "x": 105,
          "y": 54,
          "align": "center",
          "latex": "\\int_a^b f(x)\\,dx=F(b)-F(a)"
        }
      ]
    }
  ]
}
```

- 默认使用 A4 白纸。可用 `paper` 指定尺寸，或用 `background` 指向 PDF。文稿文件中的底版相对路径以该文件所在目录为准。
- 页码从 1 开始，原点在可见页面的左上角，向右和向下为正。支持 `mm` 和 `pt`，回执尺寸统一用毫米。
- 每条指令选择 `text`、`latex` 或 `content`。行内公式用单个美元符号包围。独立公式直接传入 `latex`，JSON 中的反斜杠要转义。公式解析使用 KaTeX，支持常用分式、上下标、根式、矩阵、积分和求和。
- `preflight` 返回缺字、结构补字、位置和重叠信息。重叠检查只覆盖写入的内容，底版上的印刷文字和图片需要通过预览确认。
- 保持模型、采样、排版配置、指令编号和随机种子一致，有助于复现输出。默认排版参数见 [typography.mjs](lib/typography.mjs)。如需自定义，可将 `INKSTONE_TYPOGRAPHY` 指向仓库外的本地 JSON 文件。只填写需要覆盖的字段即可。
- 输出必须使用新文件名。SVG 是单页透明笔迹层。PDF 默认保留矢量路径。使用 `--format raster_pdf --dpi 400` 可导出纯图 PDF。

完整文稿格式见 [schema.json](schema.json)。

## MCP 调用

```sh
node bin/inkstone.mjs serve
```

将客户端的工作目录指向允许读写文稿的文件夹，并为服务进程配置所需的环境变量。也可以设置 `INKSTONE_WORKSPACE`，或通过 `INKSTONE_READ_ROOTS` 和 `INKSTONE_WRITE_ROOTS` 添加目录。仅授权所需的文件夹。

| 工具 | 用途 |
| --- | --- |
| `models`、`load_model` | 列出模型并选择本机档案 |
| `preflight` | 检查文稿、覆盖范围和页面边界 |
| `compose` | 固定一段笔迹，返回可复用的 `ink_id` 和尺寸 |
| `render`、`preview`、`export` | 合成稿件、预览页面、导出文件 |
| `sample_sheet`、`import_samples` | 生成补字格纸，导入相应 PDF 中的黑色矢量笔迹 |

工具参数见 [tools.json](tools.json)。用 `node bin/inkstone.mjs call <工具名> -` 可以直接从标准输入传入 JSON。

## 数据存放

模型从 `INKSTONE_HOME/profiles` 加载。冻结笔迹、文稿和采样保存在 `INKSTONE_HOME/state`。`preflight` 不存稿。请将模型、排版配置、个人采样、输出文件和本机客户端配置留在源码仓库之外。SVG 含有字符标签和可复用的笔画路径，分享前请检查内容。
