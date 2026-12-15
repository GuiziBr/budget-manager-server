// Vercel Function entry. The bundle is built by `npm run build:vercel`.
const mod = require("../dist/vercel.js")

module.exports = mod.default ?? mod
