# Changelog

## [0.3.0](https://github.com/Dynatrace/openfeature-provider-js/compare/openfeature-provider-node-v0.2.0...openfeature-provider-node-v0.3.0) (2026-12-08)


### ⚠ BREAKING CHANGES

* align metrics options and behavior across web and node ([#73](https://github.com/Dynatrace/openfeature-provider-js/issues/73))

### ✨ New Features

* align metrics options and behavior across web and node ([#73](https://github.com/Dynatrace/openfeature-provider-js/issues/73)) ([f9cd8b4](https://github.com/Dynatrace/openfeature-provider-js/commit/f9cd8b48a8607b349965027546423775c80943cd))

## [0.2.0](https://github.com/Dynatrace/openfeature-provider-js/compare/openfeature-provider-node-v0.1.0-alpha...openfeature-provider-node-v0.2.0) (2026-12-03)


### ⚠ BREAKING CHANGES

* update flagd-core to the latest major ([#47](https://github.com/Dynatrace/openfeature-provider-js/issues/47))

### ✨ New Features

* add SSE change notifications to the node provider ([#37](https://github.com/Dynatrace/openfeature-provider-js/issues/37)) ([d86af5a](https://github.com/Dynatrace/openfeature-provider-js/commit/d86af5abf9deac1ab6e67779836855f4dc8deff1))
* base provider state on CDN fetches only, not SSE connection state ([#46](https://github.com/Dynatrace/openfeature-provider-js/issues/46)) ([1dbb9ec](https://github.com/Dynatrace/openfeature-provider-js/commit/1dbb9ec73dc8e626672cd1f6774d7149c93f402b))
* read provider config from environment variables (ref: AI-1638) ([#60](https://github.com/Dynatrace/openfeature-provider-js/issues/60)) ([7a5bd21](https://github.com/Dynatrace/openfeature-provider-js/commit/7a5bd21be35f8023020b0731973d4a53c36c09c8))
* send per-evaluation flag version in metrics ([#66](https://github.com/Dynatrace/openfeature-provider-js/issues/66)) ([ebbb4a2](https://github.com/Dynatrace/openfeature-provider-js/commit/ebbb4a2e9dc64b7ce8529d68423d20f56bee42f0))
* update flagd-core to the latest major ([#47](https://github.com/Dynatrace/openfeature-provider-js/issues/47)) ([55a9232](https://github.com/Dynatrace/openfeature-provider-js/commit/55a9232d3335895c0c888a2bc0350a6a8296f8f5))


### 🐛 Bug Fixes

* **deps:** Bump the minor-and-patch group with 11 updates ([#56](https://github.com/Dynatrace/openfeature-provider-js/issues/56)) ([00f3040](https://github.com/Dynatrace/openfeature-provider-js/commit/00f30400e5877313a45496ec48dcea83c7beaf6d))
* e2e background steps adjustments ([#65](https://github.com/Dynatrace/openfeature-provider-js/issues/65)) ([2002a8f](https://github.com/Dynatrace/openfeature-provider-js/commit/2002a8f21b3ee58165b810d00b4a5e3d89c947a8))
* expose ./package.json in package exports ([#40](https://github.com/Dynatrace/openfeature-provider-js/issues/40)) ([afae7b9](https://github.com/Dynatrace/openfeature-provider-js/commit/afae7b923ebb8523e7089b6c231fc087cc8a5435))


### 🧹 Chore

* drop alpha prerelease; release-as next minor ([#72](https://github.com/Dynatrace/openfeature-provider-js/issues/72)) ([1671ed2](https://github.com/Dynatrace/openfeature-provider-js/commit/1671ed2cec4723313aa98822c055c86f95dec05b))

## [0.1.0-alpha](https://github.com/Dynatrace/openfeature-provider-js/compare/openfeature-provider-node-v0.0.1-alpha...openfeature-provider-node-v0.1.0-alpha) (2026-09-25)


### ⚠ BREAKING CHANGES

* rename metricsUrl to metricsOrigin, accept origin-only value ([#28](https://github.com/Dynatrace/openfeature-provider-js/issues/28))

### ✨ New Features

* add a shared logger and route node provider diagnostics through it ([#34](https://github.com/Dynatrace/openfeature-provider-js/issues/34)) ([a11fe8c](https://github.com/Dynatrace/openfeature-provider-js/commit/a11fe8c7adce686745bc53c20b57153367fc98ca))
* add CDN fetcher and polling manager for node provider ([#14](https://github.com/Dynatrace/openfeature-provider-js/issues/14)) ([fa5889b](https://github.com/Dynatrace/openfeature-provider-js/commit/fa5889bb4598205e6aa406977e6f030a61f7556f))
* add server metrics flusher and wire into node provider ([#17](https://github.com/Dynatrace/openfeature-provider-js/issues/17)) ([32e2cc5](https://github.com/Dynatrace/openfeature-provider-js/commit/32e2cc5dce5d8d7c36121d3e8f3aa4854e1f1625))
* rename metricsUrl to metricsOrigin, accept origin-only value ([#28](https://github.com/Dynatrace/openfeature-provider-js/issues/28)) ([28f5a14](https://github.com/Dynatrace/openfeature-provider-js/commit/28f5a144dbe27d841406eb042ad90efb2aeb9214))
* scaffold node provider package ([#13](https://github.com/Dynatrace/openfeature-provider-js/issues/13)) ([c773d09](https://github.com/Dynatrace/openfeature-provider-js/commit/c773d099ce3d11adf96d54db6b03109f24119571))
* wire flagd-core, polling, and provider state machine ([#16](https://github.com/Dynatrace/openfeature-provider-js/issues/16)) ([3a79745](https://github.com/Dynatrace/openfeature-provider-js/commit/3a79745be7f42b57e9ae8db823784be7cdaee6a9))


### 🐛 Bug Fixes

* reject configOrigin with user info and normalise the origin ([#26](https://github.com/Dynatrace/openfeature-provider-js/issues/26)) ([0ee4fbd](https://github.com/Dynatrace/openfeature-provider-js/commit/0ee4fbd2b4ce10bb40b382b210073a99a776e35c))


### 📚 Documentation

* add a runnable node provider quickstart example ([#35](https://github.com/Dynatrace/openfeature-provider-js/issues/35)) ([3b0b7d9](https://github.com/Dynatrace/openfeature-provider-js/commit/3b0b7d91aedf2be75da52cf27bff15eaf432b523))
* align READMEs with the standard provider format ([#32](https://github.com/Dynatrace/openfeature-provider-js/issues/32)) ([b7b8bfc](https://github.com/Dynatrace/openfeature-provider-js/commit/b7b8bfc7c1d5959a1d99ddbc02761c429f625760))
