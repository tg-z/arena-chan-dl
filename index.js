#!/usr/bin/env node
const R = require('ramda');
const fs = require('fs');
const axios = require('axios');
const parameterize = require('parameterize');
const mime = require('mime');
const chalk = require('chalk')
const makeDir = require('make-dir');
const yargs = require('yargs');
yargs
  .scriptName('arena-chan-dl')
  .usage('$0 <cmd> <slug> [options]')
  .command('get <slug>','download contents of an are.na channel', function (yargs) {
    return yargs.positional('slug', {
      type: 'string',
      default: 'frog',
      describe: 'slug of the channel to download'
    })
  }, function (argv) {
    console.log(chalk.blue('Fetching the channel', argv.slug))
  })

  .example('$0 get frog','download specific are.na channel')
  .help()
  .alias('h','help')
  .alias('V','version')
  .argv
const updateNotifier = require('update-notifier');
const pkg = require('./package.json');
const notifier = updateNotifier({
	pkg,
	updateCheckInterval: 1000 * 60 * 60 * 24 * 7
}).notify();

const args = process.argv.slice(2);
const flags = args.filter(a => a.startsWith('--'));
const positional = args.filter(a => !a.startsWith('--'));
const slug = positional[1];
const dir = positional[2];
const writeManifest = flags.includes('--manifest');
const getAttachments = flags.includes('--attachments');
const UA = { 'User-Agent': 'Mozilla/5.0 (arena-chan-dl)' };
const per = 100; // Content pagination limit
const chunkBy = 10; // N of images to download simultaneously
let count = 0;

const channel = slug => ({
  thumb: () => {
    return axios.get(`https://api.are.na/v2/channels/${slug}/thumb`);
  },

  page: ({ page, per }) => {
    console.log(`Fetching page <${page}>`);
    return axios.get(`https://api.are.na/v2/channels/${slug}/contents?page=${page}&per=${per}`).catch(err => {
      console.error(`Failed to download the page <${page}>: ${err.stack}`);
    });
  },

  block: block => {
    count = count + 1

    console.log(chalk.cyan(`Download #${count}: ${block.id}`))

    if (!block.image) {
      console.log(`Block ${block.id} not downloaded because it does not have an image`)
      return Promise.resolve()
    };

    console.log(chalk.grey(`Downloading <${block.image.original.url}>`));

    const sdir = `${dir}/${slug}`;
(async () => {
    const path = await makeDir(sdir);
 
    console.log(path);
})();
    // if (!fs.existsSync(sdir)) fs.mkdirSync(sdir);

    return axios
      .get(block.image.original.url, { responseType: 'arraybuffer' })
      .then(({ data }) => {
        const title = block.title ? parameterize(block.title) : block.id;
	// const fileName = url => url.substring(url.lastIndexOf('/') + 1);
        // const extension = fileName(block.image.original.url);
	const ext = mime.getExtension(block.image.content_type);
        const filename = `${sdir}/${block.id}_${title}.${ext}`;
        console.log(chalk.grey(`Writing <${filename}>`));

        fs.writeFileSync(filename, data);
      })
      .catch(err => {
        console.error(chalk.redBright(`Failed to download the block <${block.id}>: ${err.stack}`));
      });
  },

  attachment: block => {
    if (!block.attachment || !block.attachment.url) return Promise.resolve();

    const sdir = `${dir}/${slug}`;
    const title = block.title ? parameterize(block.title) : block.id;
    const ext = block.attachment.extension || 'bin';
    const filename = `${sdir}/${block.id}_${title}.${ext}`;

    console.log(chalk.magenta(`Downloading attachment <${block.attachment.file_name}> (${block.attachment.file_size_display})`));

    return axios
      .get(block.attachment.url, { responseType: 'arraybuffer', headers: UA })
      .then(({ data }) => {
        console.log(chalk.grey(`Writing <${filename}>`));
        fs.writeFileSync(filename, data);
      })
      .catch(err => {
        console.error(chalk.redBright(`Failed to download the attachment <${block.id}>: ${err.stack}`));
      });
  },
});

const buildManifest = async (meta, contents) => {
  const sdir = `${dir}/${slug}`;
  await makeDir(sdir);

  const fileName = (b, ext) => `${b.id}_${b.title ? parameterize(b.title) : b.id}.${ext}`;

  const blocks = contents.map(b => ({
    id: b.id,
    class: b.class,
    title: b.title || null,
    description: b.description || null,
    arena_url: `https://www.are.na/block/${b.id}`,
    source_url: b.source && b.source.url ? b.source.url : null,
    image_url: b.image && b.image.original ? b.image.original.url : null,
    attachment_url: b.attachment && b.attachment.url ? b.attachment.url : null,
    content_type: b.image ? b.image.content_type : (b.attachment ? b.attachment.content_type : null),
    image_file: b.image ? fileName(b, mime.getExtension(b.image.content_type)) : null,
    attachment_file: (getAttachments && b.attachment) ? fileName(b, b.attachment.extension || 'bin') : null,
    added_by: b.user ? (b.user.username || b.user.full_name) : null,
    created_at: b.created_at,
    connected_at: b.connected_at,
    position: b.position,
  }));

  const manifest = {
    generated_at: new Date().toISOString(),
    channel: { slug, id: meta.id, title: (meta.title || '').trim(), length: meta.length },
    counts: {
      total: blocks.length,
      by_class: blocks.reduce((m, b) => ((m[b.class] = (m[b.class] || 0) + 1), m), {}),
    },
    blocks,
  };

  const filename = `${sdir}/manifest.json`;
  console.log(chalk.green(`Writing manifest <${filename}> (${blocks.length} blocks)`));
  fs.writeFileSync(filename, JSON.stringify(manifest, null, 2));
};

const client = channel(slug);
let channelMeta;

client
  .thumb()
  .then(({ data }) => {
    channelMeta = data;
    const { title, length } = data;
    const numberOfPages = Math.ceil(length / per);
    console.log(chalk.blue(`The channel <${title}> has ${length} blocks. Proceeding to download...`));
    const request = i => client.page({ page: i + 1, per });
    return Promise.all(R.times(request, numberOfPages));
  })
  .then(async responses => {
    const contents = responses.reduce(((memo, { data: { contents } }) => memo.concat(contents)), []);

    await R
      .splitEvery(chunkBy, contents)
      .reduce((lastPromise, blocks) => {
        return lastPromise.then(() => Promise.all(blocks.map(client.block)));
      }, Promise.resolve());

    if (getAttachments) {
      const atts = contents.filter(b => b.attachment && b.attachment.url);
      console.log(chalk.blue(`Found ${atts.length} attachment(s). Proceeding to download...`));
      await atts.reduce((p, b) => p.then(() => client.attachment(b)), Promise.resolve());
    }

    if (writeManifest) await buildManifest(channelMeta, contents);
  })
  .catch(err => {
    console.error(chalk.redBright(`An error occurred: ${err.stack}`));
  });
