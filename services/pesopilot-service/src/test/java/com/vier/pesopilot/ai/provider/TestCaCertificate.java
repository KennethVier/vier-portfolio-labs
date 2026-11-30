package com.vier.pesopilot.ai.provider;

/** Self-signed synthetic test CA (CN=PesoPilot Test CA, basicConstraints CA:true, valid ~100y). Not a secret. */
public final class TestCaCertificate {

    public static final String BODY = "MIIBYzCCAQmgAwIBAgIJAN4gkmPhWjV6MAoGCCqGSM49BAMDMBwxGjAYBgNVBAMTEVBlc29QaWxvdCBUZXN0IENBMCAXDTI2MTEzMDA4MDgxNloYDzIxMjYxMTA2MDgwODE2WjAcMRowGAYDVQQDExFQZXNvUGlsb3QgVGVzdCBDQTBZMBMGByqGSM49AgEGCCqGSM49AwEHA0IABGJ5Np7AlWUNdSHHughEO743EXhSkrRuRvUPxuw7PdZU3ouXnpKNowcw1rQJJlu6fe6UFMjcVU9MRjOb2i3QAqejMjAwMB0GA1UdDgQWBBSN4pri5N1MnNXqwWZEMmmpFUNGiDAPBgNVHRMBAf8EBTADAQH/MAoGCCqGSM49BAMDA0gAMEUCIQC2nI+G7sT+dK7W2miHYKpKOcH9h6CCc10CTBV8hBUU7QIgIyJ30KS6+i2qTkS0Aey4TAoSZQJB2qxlCLyYxudMPT0=";

    public static final String PEM = "-----BEGIN CERTIFICATE-----\n" + BODY + "\n-----END CERTIFICATE-----\n";

    private TestCaCertificate() {
    }
}
