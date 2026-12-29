'use strict'

const fs = require('node:fs')
const path = require('node:path')
const CleanCSS = require('clean-css')

const directory = path.resolve('public/css')
const files = fs.readdirSync(directory).filter((name) => name.endsWith('.css'))
if (!files.length) throw new Error('No stylesheets found in ' + directory)

const outputs = files.map((name) => {
  const file = path.join(directory, name)
  const { styles, errors, warnings } = new CleanCSS({
    level: 1,
    rebase: false
  }).minify(fs.readFileSync(file, 'utf8'))
  for (const warning of warnings) console.warn(name, warning)
  if (errors.length) throw new Error(name + ': ' + errors.join('\n'))
  return { file, styles }
})

for (const { file, styles } of outputs) fs.writeFileSync(file, styles)
