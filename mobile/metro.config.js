// Metro config: let the app import ../shared (API contract + seed data) from the monorepo.
const path = require("path");
const { getDefaultConfig } = require("expo/metro-config");

const projectRoot = __dirname;
const sharedRoot = path.resolve(projectRoot, "../shared");

const config = getDefaultConfig(projectRoot);
config.watchFolders = [sharedRoot];
// shared/ has no dependencies of its own; resolve everything from mobile/node_modules.
config.resolver.nodeModulesPaths = [path.resolve(projectRoot, "node_modules")];

module.exports = config;
