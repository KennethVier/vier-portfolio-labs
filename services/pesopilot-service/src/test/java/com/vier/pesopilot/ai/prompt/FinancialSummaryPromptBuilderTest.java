package com.vier.pesopilot.ai.prompt;

import com.vier.pesopilot.ai.dto.context.AiPromptContextDto;
import com.vier.pesopilot.ai.dto.context.CashflowInsightDto;
import com.vier.pesopilot.ai.dto.context.ConversationContextDto;
import com.vier.pesopilot.ai.dto.context.FinancialSummaryDto;
import com.vier.pesopilot.ai.dto.context.GoalInsightDto;
import com.vier.pesopilot.ai.dto.context.HealthInsightDto;
import com.vier.pesopilot.ai.dto.context.InsightsDto;
import com.vier.pesopilot.ai.dto.context.MemoryContextDto;
import com.vier.pesopilot.ai.dto.context.MemoryItemDto;
import com.vier.pesopilot.ai.dto.context.RecentMessageDto;
import com.vier.pesopilot.ai.dto.context.RecommendationItemDto;
import com.vier.pesopilot.ai.dto.context.SummaryMetadataDto;
import com.vier.pesopilot.ai.dto.context.SummaryParagraphDto;
import com.vier.pesopilot.ai.dto.context.SummarySectionDto;
import com.vier.pesopilot.ai.dto.context.TopicStateDto;
import com.vier.pesopilot.ai.exception.AiValidationException;
import org.junit.jupiter.api.Test;
import tools.jackson.databind.ObjectMapper;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

class FinancialSummaryPromptBuilderTest {

        private final ObjectMapper objectMapper = new ObjectMapper();

        @Test
        void minimizesPayloadByOmittingGoalsHealthConversationAndMemoryIncludingNestedSummaryParagraphs() {
                SummaryMetadataDto metadata = new SummaryMetadataDto("s1", "cutoff", "1.0.0", "1.0.0", "1.0.0", "en",
                                "PHP");
                SummaryParagraphDto allowedParagraph = new SummaryParagraphDto(
                                "p1",
                                "Remaining cash is P12,500.",
                                "current",
                                List.of("cashflow", "health"),
                                List.of("rec-1", "rec-goal"));
                SummaryParagraphDto healthParagraph = new SummaryParagraphDto(
                                "position_health",
                                "Health score is 85 out of 100.",
                                "current",
                                List.of("health"),
                                List.of("rec-health"));
                SummaryParagraphDto goalParagraph = new SummaryParagraphDto(
                                "risk_goals_no_contributions",
                                "No goal contributions recorded this cutoff.",
                                "current",
                                List.of("goals"),
                                List.of("rec-goal"));
                SummarySectionDto mixedSection = new SummarySectionDto(
                                "overview",
                                "Overview",
                                List.of(allowedParagraph, healthParagraph, goalParagraph));
                SummarySectionDto prohibitedOnlySection = new SummarySectionDto(
                                "goals",
                                "Goals Overview",
                                List.of(goalParagraph));
                FinancialSummaryDto summary = new FinancialSummaryDto(
                                "1.0.0",
                                "current_cutoff",
                                "2026-10-18T10:00:00Z",
                                metadata,
                                "ready",
                                List.of(mixedSection, prohibitedOnlySection));

                RecommendationItemDto allowedRec = new RecommendationItemDto(
                                "rec-1", "savings", "maintain_savings", "Maintain Savings", "Keep saving 25%.",
                                "positive", 1, 1,
                                List.of("Savings Rate: 25%"), List.of("rule-1"));
                RecommendationItemDto goalRec = new RecommendationItemDto(
                                "rec-goal", "goals", "review_goal", "Goal Rec", "Goal detail", "medium", 2, 2,
                                List.of(), List.of("goal-rule"));
                RecommendationItemDto singularGoalRec = new RecommendationItemDto(
                                "rec-goal-singular", "goal", "review_goal_2", "Singular Goal Rec", "Goal detail 2",
                                "medium", 2, 3,
                                List.of(), List.of("goal-rule-2"));
                RecommendationItemDto healthRec = new RecommendationItemDto(
                                "rec-health", "health", "review_health", "Health Rec", "Health detail", "medium", 3, 4,
                                List.of(), List.of("health-rule"));

                InsightsDto insights = new InsightsDto(
                                new HealthInsightDto(85, "healthy"),
                                null, null, null,
                                new GoalInsightDto(2, 1, 1, 50000.0, 25000.0, 50.0),
                                new CashflowInsightDto(12500.0, 15000.0, "Positive", "On Pace", 110.0, 100.0, "Stable"),
                                null);

                ConversationContextDto conv = new ConversationContextDto(
                                "1.0.0", new TopicStateDto("general"), null,
                                List.of(new RecentMessageDto("user", "Private chat message")));
                MemoryContextDto mem = new MemoryContextDto(
                                "1.0.0", List.of(new MemoryItemDto("user_preference", "Private memory preference")));

                AiPromptContextDto context = new AiPromptContextDto(
                                "1.0.0", "current_cutoff", null, summary,
                                List.of(allowedRec, goalRec, singularGoalRec, healthRec), insights, conv, mem);

                FinancialSummaryPromptBuilder builder = new FinancialSummaryPromptBuilder(objectMapper, 24000);
                FinancialSummaryPromptBuilder.BuiltPrompt built = builder.build("req-1", context);

                assertTrue(built.providerPrompt().systemInstruction().contains("MANDATORY SAFETY RULES:"));
                assertTrue(built.providerPrompt().systemInstruction()
                                .contains("Never convert currencies or relabel PHP amounts as USD"));
                assertTrue(built.serializedContext().contains("Maintain Savings"));
                assertTrue(built.serializedContext().contains("12500.0"));
                assertTrue(built.serializedContext().contains("\"currency\":\"PHP\""));

                // Direct-API bypass suppression (D-5)
                assertFalse(built.serializedContext().contains("Goal Rec"));
                assertFalse(built.serializedContext().contains("Singular Goal Rec"));
                assertFalse(built.serializedContext().contains("Health Rec"));
                assertFalse(built.serializedContext().contains("Health score is 85"));
                assertFalse(built.serializedContext().contains("No goal contributions recorded"));
                assertFalse(built.serializedContext().contains("Goals Overview"));
                assertFalse(built.serializedContext().contains("rec-goal"));
                assertFalse(built.serializedContext().contains("totalTargetAmount"));
                assertFalse(built.serializedContext().contains("Private chat message"));
                assertFalse(built.serializedContext().contains("Private memory preference"));
        }

        @Test
        void defaultsMissingCurrencyMetadataToPhp() {
                SummaryMetadataDto metadata = new SummaryMetadataDto("s1", "cutoff", "1.0.0", "1.0.0", "1.0.0", "en");
                SummaryParagraphDto paragraph = new SummaryParagraphDto("p1", "Remaining cash is P12,500.", "current",
                                List.of("cashflow"), List.of());
                SummarySectionDto section = new SummarySectionDto("overview", "Overview", List.of(paragraph));
                FinancialSummaryDto summary = new FinancialSummaryDto("1.0.0", "current_cutoff", "2026-10-18T10:00:00Z",
                                metadata, "ready", List.of(section));
                AiPromptContextDto context = new AiPromptContextDto(
                                "1.0.0", "current_cutoff", null, summary, List.of(),
                                new InsightsDto(null, null, null, null, null, null, null), null, null);

                FinancialSummaryPromptBuilder builder = new FinancialSummaryPromptBuilder(objectMapper, 24000);
                FinancialSummaryPromptBuilder.BuiltPrompt built = builder.build("req-currency", context);
                assertTrue(built.serializedContext().contains("\"currency\":\"PHP\""));
        }

        @Test
        void rejectsContextExceedingMaxContextChars() {
                SummaryMetadataDto metadata = new SummaryMetadataDto("s1", "cutoff", "1.0.0", "1.0.0", "1.0.0", "en");
                SummaryParagraphDto paragraph = new SummaryParagraphDto("p1", "x".repeat(600), "current", List.of(),
                                List.of());
                SummarySectionDto section = new SummarySectionDto("overview", "Overview", List.of(paragraph));
                FinancialSummaryDto summary = new FinancialSummaryDto("1.0.0", "current_cutoff", "2026-10-18T10:00:00Z",
                                metadata, "ready", List.of(section));
                AiPromptContextDto context = new AiPromptContextDto(
                                "1.0.0", "current_cutoff", null, summary, List.of(),
                                new InsightsDto(null, null, null, null, null, null, null), null, null);

                FinancialSummaryPromptBuilder smallBuilder = new FinancialSummaryPromptBuilder(objectMapper, 200);
                assertThrows(AiValidationException.class, () -> smallBuilder.build("req-oversize", context));
        }

        @Test
        void systemInstructionEnforcesSemanticDistinctionsForCategoryConcentrationPaceAndMissingIncome() {
                SummaryMetadataDto metadata = new SummaryMetadataDto("s1", "cutoff", "1.0.0", "1.0.0", "1.0.0", "en");
                SummaryParagraphDto paragraph = new SummaryParagraphDto("p1", "Food accounts for 62% of cutoff expenses.",
                                "current", List.of("expenses"), List.of());
                SummarySectionDto section = new SummarySectionDto("overview", "Overview", List.of(paragraph));
                FinancialSummaryDto summary = new FinancialSummaryDto("1.0.0", "current_cutoff", "2026-10-18T10:00:00Z",
                                metadata, "ready", List.of(section));
                AiPromptContextDto context = new AiPromptContextDto(
                                "1.0.0", "current_cutoff", null, summary, List.of(),
                                new InsightsDto(null, null, null, null, null, null, null), null, null);

                FinancialSummaryPromptBuilder builder = new FinancialSummaryPromptBuilder(objectMapper, 24000);
                FinancialSummaryPromptBuilder.BuiltPrompt built = builder.build("req-semantics", context);
                String system = built.providerPrompt().systemInstruction();

                assertTrue(system.contains("income.missingIncome is true"));
                assertTrue(system.contains("savingsCount == 0"));
                assertTrue(system.contains("expenses.topSpendingCategory"));
                assertTrue(system.contains("Never attribute an overall expense increase or decrease to a single spending category"));
                assertTrue(system.contains("expenses.currentPeriodDays"));
                assertTrue(system.contains("expenses.dailySpendingRate"));
        }
}
