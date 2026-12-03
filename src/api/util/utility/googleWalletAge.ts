import { createHash, createPrivateKey, randomBytes, X509Certificate } from "node:crypto";
import { readFile } from "node:fs/promises";
import { Config } from "@spacebar/util";
import { encode, Tag } from "cbor-x";
import { calculateJwkThumbprint, compactDecrypt, exportJWK, generateKeyPair, SignJWT } from "jose";

const protocol = "openid4vp-v1-signed";
const lifetime = 300_000;
const documents = [
    { id: "mdl", docType: "org.iso.18013.5.1.mDL", namespace: "org.iso.18013.5.1" },
    { id: "photo_id", docType: "org.iso.23220.photoid.1", namespace: "org.iso.23220.1" },
    { id: "google_id", docType: "com.google.wallet.idcard.1", namespace: "org.iso.18013.5.1" },
] as const;

type WalletChallenge = {
    nonce: string;
    expires: number;
    origin: string;
    minimum: number;
    privateKey: CryptoKey;
    thumbprint: Buffer;
};
const challenges = new Map<string, WalletChallenge>();

function pruneChallenges(now: number) {
    for (const [id, challenge] of challenges) if (challenge.expires <= now) challenges.delete(id);
}

setInterval(() => pruneChallenges(Date.now()), lifetime).unref();

function walletConfig() {
    const {
        GOOGLE_WALLET_ORIGIN: site,
        GOOGLE_WALLET_SIGNING_KEY_PATH: signingKey,
        GOOGLE_WALLET_CERTIFICATES_PATH: certificates,
        GOOGLE_WALLET_ISSUER_ROOTS_PATH: issuerRoots,
        GOOGLE_WALLET_RP_METADATA: metadata,
    } = process.env;
    const origin = site && URL.canParse(site) ? new URL(site).origin : "";
    if (!origin.startsWith("https://") || !signingKey || !certificates || !issuerRoots || !metadata || !/^[\w-]+$/.test(metadata)) return null;
    return { origin, signingKey, certificates, issuerRoots, metadata };
}

export const googleWalletAvailable = () => walletConfig() !== null;
export const googleWalletOrigin = (origin?: string) => !!origin && origin === walletConfig()?.origin;

function certificatesFrom(data: string) {
    const certificates = data.match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g);
    if (!certificates?.length) throw new Error("Missing verifier or issuer certificates");
    return certificates.map((pem) => new X509Certificate(pem));
}

export function walletSessionTranscript(origin: string, nonce: string, thumbprint: Buffer) {
    const handover = createHash("sha256")
        .update(encode([origin, nonce, thumbprint]))
        .digest();
    return encode(new Tag(encode([null, null, ["OpenID4VPDCAPIHandover", handover]]), 24));
}

export async function beginGoogleWalletAge(violationId: string) {
    const config = walletConfig();
    if (!config) throw new Error("Wallet verification is unavailable");
    const now = Date.now();
    pruneChallenges(now);
    if (challenges.size >= 1000 && !challenges.has(violationId)) throw new Error("Wallet verification is busy");

    const [signingPem, certificatePem, encryption] = await Promise.all([
        readFile(config.signingKey),
        readFile(config.certificates, "utf8"),
        generateKeyPair("ECDH-ES", { crv: "P-256", extractable: true }),
    ]);
    const [leaf, ...chain] = certificatesFrom(certificatePem);
    const signingKey = createPrivateKey(signingPem);
    if (!leaf.checkPrivateKey(signingKey) || now < Date.parse(leaf.validFrom) || now > Date.parse(leaf.validTo)) throw new Error("Invalid verifier certificate");
    const jwk = { ...(await exportJWK(encryption.publicKey)), use: "enc", alg: "ECDH-ES", kid: "age" };
    const minimum = Config.get().register.dateOfBirth.minimum;
    if (!Number.isInteger(minimum) || minimum < 1 || minimum > 99) throw new Error("Invalid age threshold");
    const nonce = randomBytes(32).toString("base64url");
    const dcql = documents.map(({ id, docType, namespace }) => ({
        id,
        format: "mso_mdoc",
        meta: { doctype_value: docType },
        claims: [
            { id: "age", path: [namespace, `age_over_${minimum}`], intent_to_retain: false },
            { id: "dob", path: [namespace, "birth_date"], intent_to_retain: false },
        ],
        claim_sets: [["age"], ["dob"]],
    }));
    const request = await new SignJWT({
        client_id: `x509_hash:${createHash("sha256").update(leaf.raw).digest("base64url")}`,
        expected_origins: [config.origin],
        response_type: "vp_token",
        response_mode: "dc_api.jwt",
        nonce,
        dcql_query: { credentials: dcql, credential_sets: [{ options: dcql.map(({ id }) => [id]) }] },
        client_metadata: {
            jwks: { keys: [jwk] },
            encrypted_response_enc_values_supported: ["A128GCM"],
            vp_formats_supported: { mso_mdoc: { deviceauth_alg_values: [-7], issuerauth_alg_values: [-7] } },
            gw_rp_metadata_bytes: config.metadata,
        },
    })
        .setProtectedHeader({ alg: "ES256", typ: "oauth-authz-req+jwt", x5c: [leaf, ...chain].map(({ raw }) => raw.toString("base64")) })
        .setIssuedAt()
        .setExpirationTime(Math.floor((now + lifetime) / 1000))
        .sign(signingKey);

    challenges.set(violationId, {
        nonce,
        origin: config.origin,
        expires: now + lifetime,
        minimum,
        privateKey: encryption.privateKey,
        thumbprint: Buffer.from(await calculateJwkThumbprint(jwk), "base64url"),
    });
    return { protocol, data: { request }, challenge: nonce };
}

function meetsAge(claims: Record<string, unknown>, minimum: number) {
    const disclosed = claims[`age_over_${minimum}`];
    if (typeof disclosed === "boolean") return disclosed;
    const raw = claims.birth_date;
    const input = raw instanceof Date && Number.isFinite(raw.getTime()) ? Date.prototype.toISOString.call(raw).slice(0, 10) : raw;
    if (typeof input !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(input)) throw new Error("Age claim is missing");
    const dob = new Date(`${input}T00:00:00Z`);
    if (!Number.isFinite(dob.getTime()) || dob.toISOString().slice(0, 10) !== input || dob.getTime() > Date.now()) throw new Error("Invalid birth date");
    dob.setUTCFullYear(dob.getUTCFullYear() + minimum);
    return dob.getTime() <= Date.now();
}

export async function verifyGoogleWalletAge(violationId: string, nonce: unknown, credential: unknown): Promise<boolean> {
    const config = walletConfig();
    const challenge = challenges.get(violationId);
    if (
        !config ||
        !challenge ||
        nonce !== challenge.nonce ||
        challenge.expires <= Date.now() ||
        config.origin !== challenge.origin ||
        challenge.minimum !== Config.get().register.dateOfBirth.minimum
    )
        throw new Error("Wallet request expired");
    challenges.delete(violationId);
    const { response } = (credential ?? {}) as { response?: unknown };
    if (typeof response !== "string" || response.length > 65_536) throw new Error("Invalid wallet response");
    const { plaintext } = await compactDecrypt(response, challenge.privateKey, { keyManagementAlgorithms: ["ECDH-ES"], contentEncryptionAlgorithms: ["A128GCM"] });
    const { vp_token } = JSON.parse(new TextDecoder().decode(plaintext));
    const entries = Object.entries(vp_token ?? {});
    if (entries.length !== 1) throw new Error("Expected one wallet credential");
    const [id, tokens] = entries[0];
    const requested = documents.find((doc) => doc.id === id);
    if (!requested || !Array.isArray(tokens) || tokens.length !== 1 || typeof tokens[0] !== "string" || !/^[\w-]+$/.test(tokens[0])) throw new Error("Invalid wallet presentation");

    const trusted = certificatesFrom(await readFile(config.issuerRoots, "utf8"));
    const { Verifier } = await import("@auth0/mdl");
    const verified = await new Verifier(trusted.map(String)).verify(Buffer.from(tokens[0], "base64url"), {
        encodedSessionTranscript: walletSessionTranscript(challenge.origin, challenge.nonce, challenge.thumbprint),
    });
    const [document] = verified.documents;
    if (
        verified.status !== 0 ||
        verified.documentErrors.length ||
        verified.documents.length !== 1 ||
        document.docType !== requested.docType ||
        document.issuerSigned.issuerAuth.decodedPayload.docType !== requested.docType
    )
        throw new Error("Unexpected wallet document type");
    return meetsAge(document.getIssuerNameSpace(requested.namespace), challenge.minimum);
}
