package com.vier.pesopilot.ai.quota;

import com.vier.pesopilot.ai.exception.AiExecutionUnavailableException;
import com.vier.pesopilot.ai.execution.ProviderBackedAiExecutionPort;
import com.vier.pesopilot.ai.provider.AiProviderResponse;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AiPricingCatalogReservationBoundTest {

    private static final String FLASH = "gemini-3.5-flash-lite";
    private static final String HYDROGEN = "gemini-4-hydrogen";

    private final AiPricingCatalog catalog = new AiPricingCatalog(true);

    @Test
    void inputBoundCoversSystemInstructionAndUserPromptUtf8BytesPlusFraming() {
        String system = "S".repeat(10_000);
        String user = "u".repeat(2_000);
        long bound = AiPricingCatalog.boundInputTokens(system, user);
        assertEquals(12_000L + AiPricingCatalog.INPUT_FRAMING_TOKENS, bound);
        assertTrue(bound > AiPricingCatalog.boundInputTokens(null, user));
    }

    @Test
    void unicodeCannotExceedBoundWhereCharsDividedByThreeWould() {
        String cjk = "金".repeat(9_000);        // 3 UTF-8 bytes each
        String emoji = "😀".repeat(3_000);       // 4 UTF-8 bytes (2 UTF-16 chars) each
        long bytes = cjk.getBytes(StandardCharsets.UTF_8).length + emoji.getBytes(StandardCharsets.UTF_8).length;
        long bound = AiPricingCatalog.boundInputTokens("sys", cjk + emoji);
        assertTrue(bound >= bytes, "bound must be >= UTF-8 byte count");
        long charsOverThree = (cjk.length() + emoji.length()) / 3;
        assertTrue(bound > charsOverThree * 2, "chars/3 would badly under-reserve for Unicode");
    }

    @Test
    void failsClosedWhenBoundCannotBeEstablishedOrIsTooLarge() {
        assertThrows(AiExecutionUnavailableException.class, () -> AiPricingCatalog.boundInputTokens("s", null));
        assertThrows(AiExecutionUnavailableException.class, () -> AiPricingCatalog.boundInputTokens("s", ""));
        assertThrows(AiExecutionUnavailableException.class,
                () -> AiPricingCatalog.boundInputTokens("s", "x".repeat(250_000)));
        assertThrows(AiExecutionUnavailableException.class,
                () -> catalog.estimateConservativeReservationMicrodollars(FLASH, "MINIMAL", 0, 2048));
        assertThrows(AiExecutionUnavailableException.class,
                () -> catalog.estimateConservativeReservationMicrodollars(FLASH, "MINIMAL", 1000, 0));
        assertThrows(AiExecutionUnavailableException.class,
                () -> catalog.estimateConservativeReservationMicrodollars(FLASH, "MINIMAL", 1000, 70_000));
        assertThrows(AiExecutionUnavailableException.class,
                () -> catalog.estimateConservativeReservationMicrodollars("unknown-model", "MINIMAL", 1000, 2048));
        assertThrows(AiExecutionUnavailableException.class,
                () -> new AiPricingCatalog(false).estimateConservativeReservationMicrodollars(FLASH, "MINIMAL", 1000, 2048));
    }

    @Test
    void reservationCoversInputOutputAndNonZeroThinkingEvenAtMinimal() {
        // flash-lite: in 300_000, out 2_500_000, thinking 2_500_000 microdollars per 1M tokens
        long expected = 2_000L * 300_000L / 1_000_000L            // 600
                + 2_048L * 2_500_000L / 1_000_000L + 1            // 5120 (ceil)
                + 2_048L * 2_500_000L / 1_000_000L + 1;           // 5120 (ceil)
        long minimal = catalog.estimateConservativeReservationMicrodollars(FLASH, "MINIMAL", 2_000, 2_048);
        assertEquals(600L + 5_120L + 5_120L, minimal);
        assertTrue(minimal > expected - 3);
        assertEquals(minimal, catalog.estimateConservativeReservationMicrodollars(FLASH, null, 2_000, 2_048));
        long hydrogen = catalog.estimateConservativeReservationMicrodollars(HYDROGEN, "LOW", 2_000, 2_048);
        assertEquals(4_000L + 24_576L + 24_576L, hydrogen);
    }

    @Test
    void reservationAlwaysCoversWorstCaseDocumentedUsage() {
        // Documented hard ceiling: prompt <= bound, thoughts + candidates <= maxOutputTokens.
        long input = 6_500;
        int max = 2_048;
        long reserved = catalog.estimateConservativeReservationMicrodollars(FLASH, "MINIMAL", input, max);
        long worst = catalog.calculateSettledMicrodollars(FLASH, (int) input, max, max, 0L);
        assertTrue(reserved >= worst);
        long worstSplit = catalog.calculateSettledMicrodollars(FLASH, (int) input, 0, max, 0L);
        assertTrue(reserved >= worstSplit);
    }

    @Test
    void maxSingleRequestReservationRespectsAuthorizedCeilings() {
        // Largest permitted request must still be rejectable under the authorized $0.10 daily limit.
        long worstFlash = catalog.estimateConservativeReservationMicrodollars(
                FLASH, "MINIMAL", AiPricingCatalog.MAX_INPUT_TOKEN_BOUND, 8_192);
        assertTrue(worstFlash > 0);
        long typical = catalog.estimateConservativeReservationMicrodollars(FLASH, "MINIMAL", 7_000, 2_048);
        assertTrue(typical < 100_000L, "typical request must fit within the USD 0.10 daily ceiling");
    }

    @Test
    void missingUsageMetadataSettlesAtFullConservativeReservation() {
        long reserved = 12_345L;
        assertEquals(reserved, catalog.calculateSettledMicrodollars(FLASH, null, 10, 0, reserved));
        assertEquals(reserved, catalog.calculateSettledMicrodollars(FLASH, 10, null, 0, reserved));
        assertEquals(reserved, catalog.calculateSettledMicrodollars(FLASH, 10, 10, null, reserved));
        assertEquals(reserved, catalog.calculateSettledMicrodollars(FLASH, -1, 10, 0, reserved));
        assertEquals(reserved, catalog.calculateSettledMicrodollars(FLASH, 10, 10, -5, reserved));
        assertEquals(1L, catalog.calculateSettledMicrodollars(FLASH, 0, 0, 0, reserved));
    }

    private static AiProviderResponse resp(Integer prompt, Integer out, Integer thoughts, Integer total) {
        return new AiProviderResponse("gemini", FLASH, "t", prompt, out, thoughts, total, null, null, null, "STOP");
    }

    @Test
    void absentThoughtsAreDerivedFromTotalOrKeepConservativeReservation() {
        assertEquals(300, ProviderBackedAiExecutionPort.resolveThoughtsTokens(resp(1000, 200, 300, 1500)));
        assertEquals(300, ProviderBackedAiExecutionPort.resolveThoughtsTokens(resp(1000, 200, null, 1500)));
        assertEquals(0, ProviderBackedAiExecutionPort.resolveThoughtsTokens(resp(1000, 200, null, 1200)));
        assertNull(ProviderBackedAiExecutionPort.resolveThoughtsTokens(resp(1000, 200, null, null)));
        assertNull(ProviderBackedAiExecutionPort.resolveThoughtsTokens(resp(1000, 200, null, 1100)));
        assertNull(ProviderBackedAiExecutionPort.resolveThoughtsTokens(resp(null, 200, null, 1500)));
    }
}
