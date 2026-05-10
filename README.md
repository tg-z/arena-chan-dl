# Are.na Archiver

CLI for archiving and downloading Are.na channels, including media files.

## Installation

Install globally via npm. Requires Node.js 20 or higher.

```sh
npm i -g arena-archiver
```

## Usage

```sh
# help
arena-archiver -h, --help

# define channel-slug + output path
arena-archiver get <slug> <dir>

# download channel to a relative folder
arena-archiver get frog ./downloads

# download channel to custom directory
arena-archiver get frog ~/documents/promnesia/are.na
```

## Credits

Fork of [tg-z/arena-archiver](https://github.com/tg-z/arena-archiver)

## License

MIT
