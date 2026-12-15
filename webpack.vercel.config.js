// Bundles the Vercel function into one CommonJS file. Vercel's runtime loader
// cannot require() ESM packages (@nestjs/config, better-auth, ...), so they are
// compiled into the bundle instead of being left in node_modules.
const path = require("node:path")
const webpack = require("webpack")
const TsconfigPathsPlugin = require("tsconfig-paths-webpack-plugin")

// Packages with native bindings, generated code or CJS-only layouts stay external.
const EXTERNAL = [/^@prisma\/client/, /^\.prisma\/client/, /^pg$/, /^pg-native$/]
// Optional Nest peers that are not installed.
const OPTIONAL = [
	"@nestjs/microservices",
	"@nestjs/websockets",
	"@nestjs/platform-fastify",
	"@nestjs/graphql",
	"@opentelemetry/api",
	"class-transformer",
	"class-validator"
]

module.exports = {
	mode: "production",
	target: "node",
	entry: { vercel: "./src/vercel.ts" },
	output: {
		path: path.resolve(__dirname, "dist"),
		filename: "[name].js",
		libraryTarget: "commonjs2"
	},
	resolve: {
		extensions: [".ts", ".js"],
		plugins: [new TsconfigPathsPlugin({ configFile: "tsconfig.json" })],
		// ESM-only packages need the "import" condition. is-promise (used by
		// express) ships an ESM build whose default export breaks under that
		// condition, so it is pinned to its CommonJS entry.
		alias: { "is-promise": path.resolve(__dirname, "node_modules/is-promise/index.js") },
		conditionNames: ["node", "require", "import", "default"]
	},
	module: {
		rules: [
			{
				test: /\.ts$/,
				loader: "ts-loader",
				options: { transpileOnly: true, compilerOptions: { rootDir: __dirname } },
				exclude: /node_modules/
			}
		]
	},
	externals: [
		({ request }, callback) =>
			EXTERNAL.some((re) => re.test(request))
				? callback(null, `commonjs ${request}`)
				: callback()
	],
	plugins: [
		new webpack.optimize.LimitChunkCountPlugin({ maxChunks: 1 }),
		new webpack.IgnorePlugin({
			checkResource: (resource) =>
				OPTIONAL.some((name) => resource === name || resource.startsWith(`${name}/`))
		})
	],
	optimization: { minimize: false },
	performance: { hints: false },
	stats: "errors-warnings"
}
