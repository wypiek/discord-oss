const assert = require("node:assert/strict");
const { test } = require("node:test");
const { walletSessionTranscript } = require("../../dist/api/util/utility/googleWalletAge.js");

test("the wallet verifier binds device authentication to the OpenID4VP DC API transcript", () => {
    const origin = "https://example.com";
    const nonce = "exc7gBkxjx1rdc9udRrveKvSsJIq80avlXeLHhGwqtA";
    const thumbprint = Buffer.from("4283ec927ae0f208daaa2d026a814f2b22dca52cf85ffa8f3f8626c6bd669047", "hex");
    const expected = "d818583d83f6f682764f70656e4944345650444341504948616e646f7665725820fbece366f4212f9762c74cfdbf83b8c69e371d5d68cea09cb4c48ca6daab761a";

    const render = (site, challenge, key) => Buffer.from(walletSessionTranscript(site, challenge, key)).toString("hex");
    assert.equal(render(origin, nonce, thumbprint), expected);
    assert.notEqual(render("https://different.example", nonce, thumbprint), expected);
    assert.notEqual(render(origin, nonce + "A", thumbprint), expected);
    assert.notEqual(render(origin, nonce, Buffer.alloc(32)), expected);
});
