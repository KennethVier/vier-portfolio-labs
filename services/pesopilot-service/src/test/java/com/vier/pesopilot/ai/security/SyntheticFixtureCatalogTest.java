package com.vier.pesopilot.ai.security;

import com.vier.pesopilot.ai.dto.context.AiPromptContextDto;
import com.vier.pesopilot.ai.dto.context.CashflowInsightDto;
import com.vier.pesopilot.ai.dto.context.ConversationContextDto;
import com.vier.pesopilot.ai.dto.context.InsightsDto;
import com.vier.pesopilot.ai.dto.context.MemoryContextDto;
import com.vier.pesopilot.ai.dto.context.MemoryItemDto;
import com.vier.pesopilot.ai.dto.context.RecentMessageDto;
import com.vier.pesopilot.ai.dto.context.TopicStateDto;
import com.vier.pesopilot.ai.exception.AiSyntheticModeViolationException;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.util.List;
import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertSame;
import static org.junit.jupiter.api.Assertions.assertThrows;

class SyntheticFixtureCatalogTest {

    private final ObjectMapper objectMapper = new ObjectMapper();
    private final SyntheticFixtureCatalog catalog = new SyntheticFixtureCatalog(objectMapper);

    @Test
    void matchesAllEightServerOwnedScenariosAndReturnsServerOwnedContextObject() throws Exception {
        Map<String, AiPromptContextDto> all = catalog.allFixtures();
        assertEquals(8, all.size());

        for (String scenarioId : List.of("S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8")) {
            AiPromptContextDto expected = catalog.getFixture(scenarioId);
            assertNotNull(expected, "Expected scenario " + scenarioId);

            // Round-trip through JSON to simulate a deserialized client payload
            String json = objectMapper.writeValueAsString(expected);
            AiPromptContextDto deserialized = objectMapper.readValue(json, AiPromptContextDto.class);

            SyntheticFixtureCatalog.MatchedFixture matched = catalog.verifyAndReconstruct(deserialized);
            assertEquals(scenarioId, matched.scenarioId());
            // Reconstructed object must be the exact server-owned instance, not the caller-deserialized copy
            assertSame(expected, matched.canonicalContext());
        }
    }

    @Test
    void rejectsModifiedAmountModifiedNoteNullOrNonNullConversationAndMemory() throws Exception {
        assertThrows(AiSyntheticModeViolationException.class, () -> catalog.verifyAndReconstruct(null));

        AiPromptContextDto s1 = catalog.getFixture("S1");
        String s1Json = objectMapper.writeValueAsString(s1);

        // Modified financial figure (12500.0 -> 12501.0)
        AiPromptContextDto modifiedAmount = objectMapper.readValue(
                s1Json.replace("12500.0", "12501.0"),
                AiPromptContextDto.class
        );
        assertThrows(AiSyntheticModeViolationException.class, () -> catalog.verifyAndReconstruct(modifiedAmount));

        // Modified summary narrative text (smuggled personal note)
        AiPromptContextDto modifiedText = objectMapper.readValue(
                s1Json.replace("Synthetic cutoff shows P12,500", "My real bank balance is P12,500"),
                AiPromptContextDto.class
        );
        assertThrows(AiSyntheticModeViolationException.class, () -> catalog.verifyAndReconstruct(modifiedText));

        // Non-null conversationContext or memoryContext
        AiPromptContextDto withConversation = new AiPromptContextDto(
                s1.version(),
                s1.scope(),
                s1.sourceTimestamps(),
                s1.financialSummary(),
                s1.recommendations(),
                s1.insights(),
                new ConversationContextDto("1.0.0", new TopicStateDto("general"), null, List.of(new RecentMessageDto("user", "real salary"))),
                null
        );
        assertThrows(AiSyntheticModeViolationException.class, () -> catalog.verifyAndReconstruct(withConversation));

        AiPromptContextDto withMemory = new AiPromptContextDto(
                s1.version(),
                s1.scope(),
                s1.sourceTimestamps(),
                s1.financialSummary(),
                s1.recommendations(),
                s1.insights(),
                null,
                new MemoryContextDto("1.0.0", List.of(new MemoryItemDto("user_preference", "private note")))
        );
        assertThrows(AiSyntheticModeViolationException.class, () -> catalog.verifyAndReconstruct(withMemory));

        // Arbitrary context with modified insights
        AiPromptContextDto arbitraryInsights = new AiPromptContextDto(
                s1.version(),
                s1.scope(),
                s1.sourceTimestamps(),
                s1.financialSummary(),
                s1.recommendations(),
                new InsightsDto(null, null, null, null, null,
                        new CashflowInsightDto(99999.0, 99999.0, "Positive", "On Pace", 200.0, 200.0, "Stable"),
                        null),
                null,
                null
        );
        assertThrows(AiSyntheticModeViolationException.class, () -> catalog.verifyAndReconstruct(arbitraryInsights));
    }
}
