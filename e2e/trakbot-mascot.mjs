// Bot UI unit test: 30 expressions, safe classification, server/desktop/mobile shared component.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { build } from 'esbuild';

const require = createRequire(import.meta.url);
const result = await build({
  entryPoints: ['web/src/trakbotMascot.tsx'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  jsx: 'automatic',
  write: false,
  logLevel: 'silent',
  external: ['react', 'react/jsx-runtime'],
  loader: { '.css': 'empty' },
});
const code = result.outputFiles[0].text;
const mod = { exports: {} };
new Function('module', 'exports', 'require', code)(mod, mod.exports, require);
const { BOT_REACTIONS, TrakBotMascot, botReactionFor } = mod.exports;
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

assert.equal(BOT_REACTIONS.length, 30, 'there must be exactly 30 approved reaction variants');
assert.equal(new Set(BOT_REACTIONS.map((r) => r.id)).size, 30, 'reaction IDs must be unique');
assert(BOT_REACTIONS.every((r) => r.label && r.mark && r.face), 'all variants have a visible character pose');
assert.equal(botReactionFor('Немедленно остановитесь! Тормоза неисправны.'), 'stop');
assert.equal(botReactionFor('К сожалению, вы не записаны, запись не подтверждена.'), 'thinking');
assert.notEqual(botReactionFor('Работа не выполнена.'), 'done', 'negative status must not look successful');
assert.equal(botReactionFor('Привет! Что с машиной?'), 'hello');
assert.equal(botReactionFor('Ошибка P0420: нужна проверка'), 'diagnostic');
assert.equal(botReactionFor('Спасибо, очень помогли'), 'thanks');
assert.equal(botReactionFor('Все готово!'), 'done');

for (const r of BOT_REACTIONS) {
  const html = renderToStaticMarkup(React.createElement(TrakBotMascot, { reaction: r.id, size: 'small' }));
  assert(html.includes('trakbot-mascot-truck'), r.id + ': missing common mascot');
  assert(html.includes('data-reaction="' + r.id + '"'), r.id + ': wrong approved reaction frame');
  assert(/--trak-guide-frame:(?:0%|50%|100%) (?:0%|100%)/.test(html), r.id + ': missing approved model-02 frame coordinates');
  assert(html.includes('aria-hidden="true"'), r.id + ': illustration must stay decorative');
}
const sprite = await readFile('web/public/trakbot-approved-30.webp');
assert.equal(sprite.length, 4130, 'approved 30-frame sprite file size changed');
assert.equal(createHash('sha256').update(sprite).digest('hex'),
  'd986b5c42c2487dcb594ac67bbbf0288eb327670369b0bac2cfb141e3d295bda',
  'approved sprite must remain the exact owner-selected 30-pose variant, no redraw');
const greeting = await readFile('web/public/trakbot-approved-hello.webp');
assert.equal(greeting.length, 1540, 'the approved greeting is no longer the correct image');
assert.equal(createHash('sha256').update(greeting).digest('hex'),
  '41bc2764273d153b885b2b900ecf553d8a5b3f9f65ca4e83e765b8845d28c2fc',
  'approved greeting must come from the original technician mascot');
const atlas=await readFile('web/public/trakbot-model02-atlas.webp');
assert.equal(atlas.length,195976,'approved model 02 compressed artwork must be exact');
assert.equal(createHash('sha256').update(atlas).digest('hex'),'cb92541fe03b3794b0115fe8eaaf895fd31dc295950b0d4c7d5660df35141944');
assert.match(atlas.toString('ascii',0,16),/^RIFF....WEBPVP8X/s);
assert.equal(atlas[20]&16,16,'model 02 must retain a real WebP alpha channel');
const ambient=renderToStaticMarkup(React.createElement(TrakBotMascot,{reaction:'hello',ambient:true}));
assert(ambient.includes('trakbot-guide-mascot--ambient')&&ambient.includes('trakbot-guide-parking-mark'));
const motion=await readFile('web/src/trakbotGuideMascot.css','utf8');
for(const rule of ['prefers-reduced-motion:no-preference','trak-guide-return','trak-guide-wake','trak-guide-lights'])assert(motion.includes(rule));
console.log('TrakBot: all 30 reaction IDs, approved model 02 alpha and reduced-motion variants OK');
