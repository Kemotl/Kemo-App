package app.kemo.mesh;

import com.google.crypto.tink.subtle.X25519;

import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.security.SecureRandom;

import javax.crypto.Cipher;
import javax.crypto.Mac;
import javax.crypto.spec.GCMParameterSpec;
import javax.crypto.spec.SecretKeySpec;

/**
 * End-to-end encryption, Noise "X" style (one-way, sender-authenticated):
 *   key = HKDF( DH(ephemeral, recipientStatic) || DH(senderStatic, recipientStatic) )
 *   cipher = AES-256-GCM, with both public keys bound in as associated data.
 *
 * Sealed layout: [version 1][ephemeral pub 32][sender static pub 32][iv 12][ciphertext + tag]
 *
 * Plain JCA + Tink's X25519 only. No homemade primitives.
 */
public final class Crypto {
    private Crypto() {}

    public static final byte VERSION = 1;
    private static final SecureRandom RNG = new SecureRandom();
    private static final byte[] INFO = "KemoMesh-v1".getBytes(StandardCharsets.UTF_8);
    private static final int HEADER = 1 + 32 + 32 + 12;

    public static final class KeyPair {
        public final byte[] priv;
        public final byte[] pub;

        public KeyPair(byte[] priv, byte[] pub) {
            this.priv = priv;
            this.pub = pub;
        }
    }

    public static final class Opened {
        public final byte[] senderPub;
        public final byte[] plaintext;

        Opened(byte[] senderPub, byte[] plaintext) {
            this.senderPub = senderPub;
            this.plaintext = plaintext;
        }
    }

    public static KeyPair generateKeyPair() throws GeneralSecurityException {
        byte[] priv = X25519.generatePrivateKey();
        return new KeyPair(priv, X25519.publicFromPrivate(priv));
    }

    public static KeyPair fromPrivate(byte[] priv) throws GeneralSecurityException {
        return new KeyPair(priv, X25519.publicFromPrivate(priv));
    }

    // ---------- identifiers ----------

    public static byte[] idBytes(byte[] pub) {
        byte[] h = sha256(pub);
        byte[] out = new byte[16];
        System.arraycopy(h, 0, out, 0, 16);
        return out;
    }

    /** Account id: first 16 bytes of SHA-256(public key), as 32 hex chars. Binds the id to the key. */
    public static String idOf(byte[] pub) {
        return hex(idBytes(pub));
    }

    public static String hex(byte[] b) {
        char[] d = "0123456789abcdef".toCharArray();
        char[] out = new char[b.length * 2];
        for (int i = 0; i < b.length; i++) {
            out[i * 2] = d[(b[i] >> 4) & 0xF];
            out[i * 2 + 1] = d[b[i] & 0xF];
        }
        return new String(out);
    }

    public static byte[] unhex(String s) {
        int n = s.length() / 2;
        byte[] out = new byte[n];
        for (int i = 0; i < n; i++) {
            out[i] = (byte) Integer.parseInt(s.substring(i * 2, i * 2 + 2), 16);
        }
        return out;
    }

    // ---------- server login proof ----------

    /** HMAC(DH(myPriv, serverEphemeralPub), "kemo-auth|" + nonce), hex. Proves we own the private key. */
    public static String authTag(byte[] myPriv, byte[] serverPub, String nonce) throws GeneralSecurityException {
        byte[] shared = X25519.computeSharedSecret(myPriv, serverPub);
        return hex(hmac(shared, ("kemo-auth|" + nonce).getBytes(StandardCharsets.UTF_8)));
    }

    // ---------- seal / open ----------

    public static byte[] seal(KeyPair me, byte[] theirPub, byte[] plaintext) throws GeneralSecurityException {
        byte[] ePriv = X25519.generatePrivateKey();
        byte[] ePub = X25519.publicFromPrivate(ePriv);
        byte[] dh1 = X25519.computeSharedSecret(ePriv, theirPub);
        byte[] dh2 = X25519.computeSharedSecret(me.priv, theirPub);
        byte[] key = deriveKey(dh1, dh2, ePub, me.pub, theirPub);
        byte[] iv = new byte[12];
        RNG.nextBytes(iv);

        Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
        c.init(Cipher.ENCRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, iv));
        c.updateAAD(aad(ePub, me.pub, theirPub));
        byte[] ct = c.doFinal(plaintext);

        byte[] out = new byte[HEADER + ct.length];
        out[0] = VERSION;
        System.arraycopy(ePub, 0, out, 1, 32);
        System.arraycopy(me.pub, 0, out, 33, 32);
        System.arraycopy(iv, 0, out, 65, 12);
        System.arraycopy(ct, 0, out, HEADER, ct.length);
        return out;
    }

    /** Returns null for anything malformed, tampered, or not addressed to us. */
    public static Opened open(KeyPair me, byte[] sealed) {
        try {
            if (sealed == null || sealed.length < HEADER + 16 || sealed[0] != VERSION) return null;
            byte[] ePub = new byte[32];
            byte[] sPub = new byte[32];
            byte[] iv = new byte[12];
            System.arraycopy(sealed, 1, ePub, 0, 32);
            System.arraycopy(sealed, 33, sPub, 0, 32);
            System.arraycopy(sealed, 65, iv, 0, 12);

            byte[] dh1 = X25519.computeSharedSecret(me.priv, ePub);
            byte[] dh2 = X25519.computeSharedSecret(me.priv, sPub);
            byte[] key = deriveKey(dh1, dh2, ePub, sPub, me.pub);

            Cipher c = Cipher.getInstance("AES/GCM/NoPadding");
            c.init(Cipher.DECRYPT_MODE, new SecretKeySpec(key, "AES"), new GCMParameterSpec(128, iv));
            c.updateAAD(aad(ePub, sPub, me.pub));
            byte[] pt = c.doFinal(sealed, HEADER, sealed.length - HEADER);
            return new Opened(sPub, pt);
        } catch (Exception e) {
            return null;
        }
    }

    // ---------- safety number ----------

    /** Same 60 digits on both phones when nobody is in the middle. Compare them out loud. */
    public static String safetyNumber(byte[] pubA, byte[] pubB) {
        byte[] lo = pubA;
        byte[] hi = pubB;
        if (compare(pubA, pubB) > 0) {
            lo = pubB;
            hi = pubA;
        }
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-512");
            md.update("kemo-safety".getBytes(StandardCharsets.UTF_8));
            md.update(lo);
            md.update(hi);
            byte[] h = md.digest();
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 12; i++) {
                long v = ((h[i * 4] & 0xFFL) << 24) | ((h[i * 4 + 1] & 0xFFL) << 16)
                        | ((h[i * 4 + 2] & 0xFFL) << 8) | (h[i * 4 + 3] & 0xFFL);
                String g = String.valueOf(v % 100000L);
                while (g.length() < 5) g = "0" + g;
                if (i > 0) sb.append(i % 4 == 0 ? "\n" : " ");
                sb.append(g);
            }
            return sb.toString();
        } catch (GeneralSecurityException e) {
            return "";
        }
    }

    // ---------- internals ----------

    private static int compare(byte[] a, byte[] b) {
        for (int i = 0; i < Math.min(a.length, b.length); i++) {
            int x = a[i] & 0xFF;
            int y = b[i] & 0xFF;
            if (x != y) return x - y;
        }
        return a.length - b.length;
    }

    private static byte[] aad(byte[] ePub, byte[] sPub, byte[] rPub) {
        byte[] out = new byte[96];
        System.arraycopy(ePub, 0, out, 0, 32);
        System.arraycopy(sPub, 0, out, 32, 32);
        System.arraycopy(rPub, 0, out, 64, 32);
        return out;
    }

    private static byte[] deriveKey(byte[] dh1, byte[] dh2, byte[] ePub, byte[] sPub, byte[] rPub)
            throws GeneralSecurityException {
        byte[] ikm = new byte[64];
        System.arraycopy(dh1, 0, ikm, 0, 32);
        System.arraycopy(dh2, 0, ikm, 32, 32);
        byte[] prk = hmac(aad(ePub, sPub, rPub), ikm);          // HKDF-Extract, salt = the three public keys
        byte[] t1Input = new byte[INFO.length + 1];             // HKDF-Expand, one block = 32 bytes
        System.arraycopy(INFO, 0, t1Input, 0, INFO.length);
        t1Input[INFO.length] = 1;
        return hmac(prk, t1Input);
    }

    private static byte[] hmac(byte[] key, byte[] msg) throws GeneralSecurityException {
        Mac m = Mac.getInstance("HmacSHA256");
        m.init(new SecretKeySpec(key, "HmacSHA256"));
        return m.doFinal(msg);
    }

    private static byte[] sha256(byte[] data) {
        try {
            return MessageDigest.getInstance("SHA-256").digest(data);
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException(e);
        }
    }
}
