#!/usr/bin/env node
const axios = require("axios");
const chalk = require("chalk");
const fs = require("fs");
const makeDir = require("make-dir");
const mime = require("mime");
const parameterize = require("parameterize");
const path = require("path");
const R = require("ramda");
const updateNotifier = require("update-notifier");
const yargs = require("yargs");

const argv = yargs
  .scriptName("arena-archiver")
  .usage("$0 <cmd> <slug> [options]")
  .command(
    "get <slug>",
    "download contents of an are.na channel",
    function (yargs) {
      return yargs.positional("slug", {
        type: "string",
        describe: "slug of the channel to download",
      });
    },
    function (argv) {
      console.log(chalk.blue("Fetching the channel", argv.slug));
    },
  )
  .option("dir", {
    type: "string",
    describe:
      "output directory (defaults to <cwd>/arena-archiver); a <slug> subfolder is always appended",
  })
  .option("existing", {
    type: "string",
    choices: ["skip", "overwrite"],
    default: "skip",
    describe: "how to handle files that already exist on disk",
  })
  .option("types", {
    type: "string",
    default: "image,media,attachment",
    describe: "comma-separated block classes to download: image, media, attachment, link, text",
  })
  .example("$0 get channel-slug", "download specific are.na channel")
  .example("$0 get channel-slug --dir ~/downloads", "save into ~/downloads/channel-slug/")
  .example("$0 get channel-slug --existing overwrite", "re-download existing files")
  .example("$0 get channel-slug --types attachment", "download PDFs only")
  .help()
  .alias("h", "help")
  .alias("V", "version").argv;
const pkg = require("./package.json");

const updateCheckInterval = 1000 * 60 * 60 * 24; // 1 day

const notifier = updateNotifier({ pkg, updateCheckInterval }).notify();

const args = process.argv.slice(2);
const slug = args[1];
const baseDir = argv.dir
  ? path.resolve(argv.dir)
  : path.join(process.cwd(), "arena-archiver");
const outputDir = path.join(baseDir, slug ?? "");
const existingMode = argv.existing;
const KNOWN_TYPES = new Set(["image", "media", "attachment", "link", "text"]);
const allowedTypes = new Set(
  argv.types
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean),
);
for (const t of allowedTypes) {
  if (!KNOWN_TYPES.has(t)) {
    console.error(
      chalk.redBright(
        `Unknown type <${t}>. Known types: ${[...KNOWN_TYPES].join(", ")}`,
      ),
    );
    process.exit(1);
  }
}
function resolveDownload(block) {
  switch (block.class) {
    case "Image":
      if (!block.image) return null;
      return {
        url: block.image.original.url,
        ext: mime.extension(block.image.content_type),
      };
    case "Attachment":
      if (!block.attachment) return null;
      return {
        url: block.attachment.url,
        ext:
          block.attachment.extension ||
          mime.extension(block.attachment.content_type),
      };
    case "Media":
      if (block.attachment) {
        return {
          url: block.attachment.url,
          ext:
            block.attachment.extension ||
            mime.extension(block.attachment.content_type),
        };
      }
      return null;
    case "Link":
      if (!block.image) return null;
      return {
        url: block.image.original.url,
        ext: mime.extension(block.image.content_type),
      };
    case "Text":
      return { content: block.content ?? "", ext: "md" };
    default:
      return null;
  }
}

const per = 100; // Content pagination limit
const chunkBy = 10; // N of images to download simultaneously
const maxRetries = 4;
let count = 0;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getWithRetry(url, label) {
  let lastErr;
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      return await axios.get(url);
    } catch (err) {
      lastErr = err;
      const status = err.response?.status;
      const retriable = !status || status >= 500 || status === 429;
      if (!retriable || attempt === maxRetries) break;
      const delay = 500 * 2 ** (attempt - 1);
      console.warn(
        chalk.yellow(
          `${label} failed (${status ?? err.code ?? "network"}), retrying in ${delay}ms [${attempt}/${maxRetries - 1}]`,
        ),
      );
      await sleep(delay);
    }
  }
  throw lastErr;
}

const channel = (slug) => ({
  thumb: () => {
    return getWithRetry(
      `https://api.are.na/v2/channels/${slug}/thumb`,
      `Thumb <${slug}>`,
    );
  },

  page: ({ page, per }) => {
    console.log(`Fetching page <${page}>`);
    return getWithRetry(
      `https://api.are.na/v2/channels/${slug}/contents?page=${page}&per=${per}`,
      `Page <${page}>`,
    ).catch((err) => {
      console.error(
        chalk.redBright(
          `Failed to download the page <${page}> after ${maxRetries} attempts: ${err.message}`,
        ),
      );
      return null;
    });
  },

  block: async (block) => {
    count = count + 1;

    console.log(chalk.cyan(`Download #${count}: ${block.id} (${block.class})`));

    if (!allowedTypes.has(block.class.toLowerCase())) {
      console.log(
        `Block ${block.id} skipped — class <${block.class}> not in --types`,
      );
      return;
    }

    const resolved = resolveDownload(block);
    if (!resolved) {
      console.log(
        `Block ${block.id} skipped — no downloadable content for class <${block.class}>`,
      );
      return;
    }

    await makeDir(outputDir);

    const title = block.title ? parameterize(block.title) : block.id;
    const filename = path.join(outputDir, `${block.id}_${title}.${resolved.ext}`);

    if (fs.existsSync(filename) && existingMode === "skip") {
      console.log(chalk.yellow(`Skipping <${filename}> (already exists)`));
      return;
    }

    if (resolved.content !== undefined) {
      console.log(chalk.grey(`Writing <${filename}>`));
      fs.writeFileSync(filename, resolved.content);
      return;
    }

    console.log(chalk.grey(`Downloading <${resolved.url}>`));

    try {
      const response = await axios.get(resolved.url, {
        responseType: "stream",
        headers: {
          "User-Agent":
            "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
          Accept: "*/*",
          "Accept-Language": "en-US,en;q=0.9",
          Referer: "https://www.are.na/",
        },
      });

      console.log(chalk.grey(`Writing <${filename}>`));

      await new Promise((resolve, reject) => {
        const writer = fs.createWriteStream(filename);
        response.data.pipe(writer);
        writer.on("finish", resolve);
        writer.on("error", reject);
        response.data.on("error", reject);
      });
    } catch (err) {
      console.error(
        chalk.redBright(
          `Failed to download the block <${block.id}>: ${err.stack}`,
        ),
      );
    }
  },
});

const client = channel(slug);

client
  .thumb()
  .then(({ data: { title, length } }) => {
    const numberOfPages = Math.ceil(length / per);
    console.log(
      chalk.blue(
        `The channel <${title}> has ${length} blocks. Proceeding to download...`,
      ),
    );
    const request = (i) => client.page({ page: i + 1, per });
    return Promise.all(R.times(request, numberOfPages));
  })
  .then((responses) => {
    const contents = responses.reduce((memo, response) => {
      if (!response?.data?.contents) return memo;
      return memo.concat(response.data.contents);
    }, []);

    return R.splitEvery(chunkBy, contents).reduce((lastPromise, blocks) => {
      return lastPromise.then(() => Promise.all(blocks.map(client.block)));
    }, Promise.resolve());
  })
  .then(() => {
    console.log(chalk.green(`Done. Files saved to ${outputDir}`));
  })
  .catch((err) => {
    console.error(chalk.redBright(`An error occurred: ${err.stack}`));
  });
