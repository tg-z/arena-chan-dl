# `$ arena-chan-dl`

<p align="center">
<a href="https://github.com/tg-z/arena-chan-dl/stargazers"><img alt="github stars" src="https://badgen.net/github/stars/tg-z/arena-chan-dl?color=cyan"></a>
<a href="https://www.npmjs.org/package/arena-chan-dl"><img src="https://badgen.net/npm/v/arena-chan-dl?color=cyan" alt="npm version"></a>
<a href="https://www.npmjs.org/package/arena-chan-dl"><img src="https://badgen.net/npm/dt/arena-chan-dl?color=cyan" alt="npm downloads"></a>
</p>

<p align="center">
cli tool for archiving are.na channel content with ease.
</p>

<p align="center">
  <a href="#install">install</a> •
  <a href="#usage">usage</a> •
  <a href="#extra">credit</a><br>
</p>

## install

available from the [npm](https://www.npmjs.org/) registry. requires [node.js](https://nodejs.org/en/download/) to be installed.

```bash
# install globally with npm
npm i -g arena-chan-dl
```

```bash
# install locally with git
git clone https://github.com/tg-z/arena-chan-dl

# go to repo dir
cd arena-chan-dl

# install dependencies
npm i
```

## usage
```bash
# help
arena-chan-dl -h, --help

# define channel-slug + output path
arena-chan-dl get <slug> <dir>

# download channel to a relative folder
arena-chan-dl get frog ./downloads

# download channel to custom directory
arena-chan-dl get frog ~/documents/promnesia/are.na

# also write a manifest.json (block metadata: titles, source urls, classes)
arena-chan-dl get frog ./downloads --manifest

# also download attachment files (pdfs, etc.) instead of just their thumbnails
arena-chan-dl get frog ./downloads --attachments

# flags combine
arena-chan-dl get frog ./downloads --manifest --attachments
```

### `--manifest`
writes `manifest.json` alongside the downloaded files. for every block it records the title, are.na permalink, original `source_url` (for link/media blocks the downloader can't otherwise capture), content type, the `image_file` / `attachment_file` written to disk, who added it, and timestamps — so the folder stays connected to its provenance.

### `--attachments`
the downloader normally only saves a thumbnail for `Attachment` blocks. this flag downloads the actual attached file (pdf, zip, epub, …) from are.na's cdn. note these can be large.

![demo](doc/demo.gif)

## credit
this is a fork of [aredotna/download-arena-channel](https://github.com/aredotna/download-arena-channel) <3
