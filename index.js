#!/usr/bin/env node
const axios = require("axios");
const chalk = require("chalk");
const fs = require("fs");
const makeDir = require("make-dir");
const mime = require("mime");
const parameterize = require("parameterize");
const R = require("ramda");
const updateNotifier = require("update-notifier");
const yargs = require("yargs");

const argv = yargs
  .scriptName("arena-chan-dl")
  .usage("$0 <cmd> <slug> [options]")
  .command(
    "get <slug>",
    "download contents of an are.na channel",
    function (yargs) {
      return yargs.positional("slug", {
        type: "string",
        default: "frog",
        describe: "slug of the channel to download",
      });
    },
    function (argv) {
      console.log(chalk.blue("Fetching the channel", argv.slug));
    },
  )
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
  .example("$0 get frog", "download specific are.na channel")
  .example("$0 get frog --existing overwrite", "re-download existing files")
  .example("$0 get frog --types attachment", "download PDFs only")
  .help()
  .alias("h", "help")
  .alias("V", "version").argv;
const pkg = require("./package.json");

const updateCheckInterval = 1000 * 60 * 60 * 24; // 1 day

const notifier = updateNotifier({ pkg, updateCheckInterval }).notify();

const args = process.argv.slice(2);
const slug = args[1];
const dir = "downloads";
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

  block: (block) => {
    count = count + 1;

    console.log(chalk.cyan(`Download #${count}: ${block.id}`));

    if (!block.image) {
      console.log(`Block ${block.id} not downloaded because it does not have an image`);
      return Promise.resolve();
    }

    console.log(chalk.grey(`Downloading <${block.image.original.url}>`));;

    const sdir = `${dir}/${slug}`;
(async () => {
    const path = await makeDir(sdir);

    console.log(path);
})();
    // if (!fs.existsSync(sdir)) fs.mkdirSync(sdir);

    return axios
      .get(block.image.original.url, { responseType: "arraybuffer" })
      .then(({ data }) => {
        const title = block.title ? parameterize(block.title) : block.id;
	// const fileName = url => url.substring(url.lastIndexOf('/') + 1);
        // const extension = fileName(block.image.original.url);
        const ext = mime.extension(block.image.content_type);
        const filename = `${sdir}/${block.id}_${title}.${ext}`;
        console.log(chalk.grey(`Writing <${filename}>`));

        fs.writeFileSync(filename, data);
      })
      .catch((err) => {
        console.error(chalk.redBright(`Failed to download the block <${block.id}>: ${err.stack}`));
      });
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
    const contents = responses.reduce((memo, { data: { contents } }) => memo.concat(contents), []);

    R.splitEvery(chunkBy, contents).reduce((lastPromise, blocks) => {
      return lastPromise.then(() => Promise.all(blocks.map(client.block)));
    }, Promise.resolve());
  })
  .catch((err) => {
    console.error(chalk.redBright(`An error occurred: ${err.stack}`));
  });
