package com.vier.pesopilot.ai.provider;

import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.io.TempDir;

import java.nio.file.Files;
import java.nio.file.Path;

import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertNull;

class GeminiModelValidatorTlsPolicyTest {

    private static final String POOLER = "jdbc:postgresql://aws-1-ap-southeast-1.pooler.supabase.com:5432/postgres";

    @TempDir
    Path tempDir;

    private String cert() throws Exception {
        Path f = tempDir.resolve("prod-ca-2021.crt");
        Files.writeString(f, TestCaCertificate.PEM);
        return f.toAbsolutePath().toString();
    }

    private static String v(String url) {
        return GeminiModelValidator.validateVerifiedTlsPostgresUrl(url);
    }

    @Test
    void approvedSupabaseSessionPoolerConfigurationIsAccepted() throws Exception {
        assertNull(v(POOLER + "?sslmode=verify-full&sslrootcert=" + cert()));
        assertNull(v(POOLER + "?sslrootcert=" + cert() + "&sslmode=verify-full"));
    }

    @Test
    void rejectsWeakOrMissingSslMode() throws Exception {
        String c = cert();
        for (String bad : new String[] {
                "?sslmode=require&sslrootcert=" + c,
                "?sslmode=verify-ca&sslrootcert=" + c,
                "?sslmode=disable&sslrootcert=" + c,
                "?sslmode=VERIFY-FULL&sslrootcert=" + c,
                "?sslmode=verify-full-not&sslrootcert=" + c,
                "?sslmode=&sslrootcert=" + c,
                "?sslrootcert=" + c,
                ""}) {
            assertNotNull(v(POOLER + bad), bad);
        }
    }

    @Test
    void rejectsDuplicateAndMisleadingParameters() throws Exception {
        String c = cert();
        String ok = "?sslmode=verify-full&sslrootcert=" + c;
        assertNotNull(v(POOLER + ok + "&sslmode=disable"));
        assertNotNull(v(POOLER + "?sslmode=disable&sslmode=verify-full&sslrootcert=" + c));
        assertNotNull(v(POOLER + ok + "&SSLMODE=disable"));
        assertNotNull(v(POOLER + ok + "&sslrootcert=/other.crt"));
        assertNotNull(v(POOLER + "?xsslmode=verify-full&sslrootcert=" + c));
        assertNotNull(v(POOLER + "?sslmode=verify-fullx&sslrootcert=" + c));
        assertNotNull(v(POOLER + "?application=sslmode=verify-full&sslrootcert=" + c));
        assertNotNull(v(POOLER + "?ssl%6Dode=disable&sslmode=verify-full&sslrootcert=" + c));
        assertNotNull(v(POOLER + "?sslmode=verify-full&sslrootcert=" + c + "#sslmode=disable"));
        assertNotNull(v(POOLER + "?sslmode=verify-full&&sslrootcert=" + c));
    }

    @Test
    void rejectsSslOverridesAndFactories() throws Exception {
        String ok = POOLER + "?sslmode=verify-full&sslrootcert=" + cert();
        for (String extra : new String[] {
                "&sslfactory=org.postgresql.ssl.NonValidatingFactory",
                "&sslhostnameverifier=com.evil.Any",
                "&sslfactoryarg=x", "&ssl=false", "&sslcert=/c.crt", "&sslkey=/k.key",
                "&sslpassword=x", "&sslResponseTimeout=1", "&channelBinding=disable",
                "&sslNegotiation=direct", "&gssEncMode=disable", "&host=evil.example",
                "&user=postgres", "&password=x"}) {
            assertNotNull(v(ok + extra), extra);
        }
    }

    @Test
    void rejectsBadStructureHostsAndTrickyUrls() throws Exception {
        String tail = "?sslmode=verify-full&sslrootcert=" + cert();
        assertNotNull(v(null));
        assertNotNull(v("  "));
        assertNotNull(v("jdbc:mysql://h:3306/db" + tail));
        assertNotNull(v("jdbc:postgresql:///postgres" + tail));
        assertNotNull(v("jdbc:postgresql://a.example,b.example/postgres" + tail));
        assertNotNull(v("jdbc:postgresql://user:pw@a.example:5432/postgres" + tail));
        assertNotNull(v("jdbc:postgresql://a.example:5432" + tail));
        assertNotNull(v("jdbc:postgresql://a.example:5432/postgres;sslmode=disable" + tail));
        assertNotNull(v(" " + POOLER + tail));
        assertNotNull(v(POOLER + tail + "\n"));
    }

    @Test
    void rejectsUnusableCertificates() throws Exception {
        String base = POOLER + "?sslmode=verify-full&sslrootcert=";
        assertNotNull(v(base + tempDir.resolve("missing.crt")));
        assertNotNull(v(base + tempDir));
        assertNotNull(v(base + "relative/ca.crt"));
        assertNotNull(v(base + "system"));
        Path junk = tempDir.resolve("junk.crt");
        Files.writeString(junk, "-----BEGIN CERTIFICATE-----\nTEST\n-----END CERTIFICATE-----\n");
        assertNotNull(v(base + junk));
        Path empty = tempDir.resolve("empty.crt");
        Files.writeString(empty, "");
        assertNotNull(v(base + empty));
    }
}
