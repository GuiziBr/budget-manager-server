// Runs webpack through its API (webpack-cli is not a dependency).
const webpack = require("webpack")
const config = require("../webpack.vercel.config")

webpack(config, (error, stats) => {
	if (error) {
		console.error(error)
		process.exit(1)
	}
	console.log(stats.toString({ colors: false, preset: "errors-warnings" }))
	process.exit(stats.hasErrors() ? 1 : 0)
})
