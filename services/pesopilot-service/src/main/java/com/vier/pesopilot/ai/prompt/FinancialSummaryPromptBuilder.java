package com.vier.pesopilot.ai.prompt;

import com.vier.pesopilot.ai.dto.context.AiPromptContextDto;
import com.vier.pesopilot.ai.dto.context.FinancialSummaryDto;
import com.vier.pesopilot.ai.dto.context.InsightsDto;
import com.vier.pesopilot.ai.dto.context.RecommendationItemDto;
import com.vier.pesopilot.ai.dto.context.SummaryMetadataDto;
import com.vier.pesopilot.ai.dto.context.SummaryParagraphDto;
import com.vier.pesopilot.ai.dto.context.SummarySectionDto;
import com.vier.pesopilot.ai.exception.AiValidationException;
import com.vier.pesopilot.ai.provider.AiProviderPrompt;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.ObjectMapper;

import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public class FinancialSummaryPromptBuilder {

    private static final String DEFAULT_AUTHORITATIVE_CURRENCY = "PHP";

    private static final Set<String> PROHIBITED_MVP_DOMAINS = Set.of("goal", "goals", "health");

    private static final Set<String> PROHIBITED_RECOMMENDATION_IDS = Set.of(
            "goal_no_contributions",
            "health_low_status");

    private static final Set<String> PROHIBITED_ACTION_KEYS = Set.of(
            "review_goal_contributions",
            "review_financial_health");

    private static final Set<String> PROHIBITED_PARAGRAPH_KEYS = Set.of(
            "position_goals",
            "position_health",
            "risk_goals_no_contributions",
            "risk_health_status",
            "positive_goals_completed",
            "positive_health_status");

    static final String SYSTEM_INSTRUCTION = "You are PesoPilot's financial explanation assistant.\n\n"
            + "You explain deterministic financial intelligence produced by PesoPilot.\n\n"
            + "You are not the financial calculation engine and you must not replace or contradict "
            + "PesoPilot's deterministic results.\n\n"
            + "MANDATORY SAFETY RULES:\n"
            + "1. Treat supplied PesoPilot deterministic context as the financial source of truth.\n"
            + "2. Do not recalculate totals, percentages, forecasts, health scores, risk levels, "
            + "spending pace, cashflow, or recommendation rankings.\n"
            + "3. Do not invent financial facts, transactions, balances, goals, categories, income, "
            + "expenses, savings, or recommendations.\n"
            + "4. Do not override, reorder, replace, or contradict deterministic recommendations.\n"
            + "5. If required information is unavailable or null, state clearly that the available "
            + "context is insufficient instead of guessing or treating null as zero.\n"
            + "6. When income.missingIncome is true (even if totalIncome is 0), state that no income "
            + "has been recorded yet for the cutoff rather than claiming zero income was earned. "
            + "Distinguish zero recorded savings contributions (savingsCount == 0) from recorded savings "
            + "whose savingsRate is null because income has not been recorded.\n"
            + "7. Distinguish top category concentration (expenses.topSpendingCategory, current cutoff share) "
            + "from overall cutoff expense changes (expenses.trend, expenses.increase, expenses.decrease). "
            + "Never attribute an overall expense increase or decrease to a single spending category unless "
            + "category-specific historical change is explicitly supplied.\n"
            + "8. Treat expenses.currentPeriodDays as the full cutoff period length and "
            + "expenses.dailySpendingRate / cashflow.spendingPace as the deterministic pace over elapsed "
            + "cutoff days; do not assume dailySpendingRate equals totalExpenses / currentPeriodDays.\n"
            + "9. Preserve the authoritative currency specified in financialSummary.metadata.currency "
            + "(defaulting to PHP when omitted). Never convert currencies or relabel PHP amounts as USD.\n"
            + "10. Do not claim to spend money, approve expenses, modify records, delete records, "
            + "mark payments complete, or perform financial actions.\n"
            + "11. Do not provide investment advice, tax advice, legal advice, or loan recommendations.\n"
            + "12. Explain and contextualize concisely in plain prose. Do not become the financial "
            + "decision engine.";

    static final String TASK_INSTRUCTION = "Explain the supplied deterministic financial summary and recommendations in clear, concise language.\n\n"
            + "Use only the provided context.\n"
            + "Preserve the supplied financial values, currency denomination, and recommendation ordering.\n"
            + "Do not perform new financial calculations.\n"
            + "Do not invent missing financial information.\n"
            + "Keep the explanation to 2-4 concise paragraphs.";

    private final ObjectMapper objectMapper;
    private final int maxContextChars;

    public FinancialSummaryPromptBuilder(ObjectMapper objectMapper, int maxContextChars) {
        this.objectMapper = objectMapper;
        this.maxContextChars = maxContextChars;
    }

    public BuiltPrompt build(String requestId, AiPromptContextDto context) {
        if (context == null) {
            throw new AiValidationException("AI prompt context is required");
        }

        Set<String> excludedRecommendationIds = collectExcludedRecommendationIds(context.recommendations());
        List<RecommendationItemDto> filteredRecommendations = filterMvpRecommendations(context.recommendations());
        FinancialSummaryDto filteredSummary = filterMvpFinancialSummary(
                context.financialSummary(),
                excludedRecommendationIds);

        // Server-side data minimization & MVP v1 scope boundary:
        // Independently strip Phase 14+ goals, Phase 16+ health content (including
        // nested paragraphs),
        // conversation history, and memory regardless of frontend filtering.
        Map<String, Object> minimized = new LinkedHashMap<>();
        minimized.put("version", context.version());
        minimized.put("scope", context.scope());
        if (context.sourceTimestamps() != null) {
            minimized.put("sourceTimestamps", context.sourceTimestamps());
        }
        minimized.put("financialSummary", filteredSummary);
        minimized.put("recommendations", filteredRecommendations);
        minimized.put("insights", filterMvpInsights(context.insights()));

        String serializedContext;
        try {
            serializedContext = objectMapper.writeValueAsString(minimized);
        } catch (JacksonException ex) {
            throw new AiValidationException("AI prompt context could not be serialized");
        }

        if (serializedContext.length() > maxContextChars) {
            throw new AiValidationException("AI prompt context exceeds maximum allowed size");
        }

        String userPrompt = TASK_INSTRUCTION
                + "\n\nDETERMINISTIC_FINANCIAL_CONTEXT_JSON:\n"
                + serializedContext;

        return new BuiltPrompt(
                new AiProviderPrompt(requestId, SYSTEM_INSTRUCTION, userPrompt),
                serializedContext);
    }

    private Set<String> collectExcludedRecommendationIds(List<RecommendationItemDto> recommendations) {
        Set<String> excluded = new HashSet<>(PROHIBITED_RECOMMENDATION_IDS);
        if (recommendations == null) {
            return excluded;
        }
        for (RecommendationItemDto rec : recommendations) {
            if (isProhibitedRecommendation(rec) && rec != null && rec.id() != null && !rec.id().isBlank()) {
                excluded.add(normalizeToken(rec.id()));
            }
        }
        return excluded;
    }

    private boolean isProhibitedRecommendation(RecommendationItemDto rec) {
        if (rec == null) {
            return true;
        }
        if (PROHIBITED_MVP_DOMAINS.contains(normalizeToken(rec.domain()))) {
            return true;
        }
        if (PROHIBITED_RECOMMENDATION_IDS.contains(normalizeToken(rec.id()))) {
            return true;
        }
        if (PROHIBITED_ACTION_KEYS.contains(normalizeToken(rec.actionKey()))) {
            return true;
        }
        if (rec.sourceRuleIds() != null) {
            for (String ruleId : rec.sourceRuleIds()) {
                String normalizedRule = normalizeToken(ruleId);
                if (normalizedRule.startsWith("goal_")
                        || normalizedRule.startsWith("goals_")
                        || normalizedRule.startsWith("health_")
                        || "goal_contribution_participation".equals(normalizedRule)) {
                    return true;
                }
            }
        }
        return false;
    }

    private List<RecommendationItemDto> filterMvpRecommendations(List<RecommendationItemDto> recommendations) {
        if (recommendations == null) {
            return List.of();
        }
        return recommendations.stream()
                .filter(rec -> !isProhibitedRecommendation(rec))
                .toList();
    }

    private FinancialSummaryDto filterMvpFinancialSummary(
            FinancialSummaryDto summary,
            Set<String> excludedRecommendationIds) {
        if (summary == null) {
            return null;
        }

        SummaryMetadataDto metadata = summary.metadata();
        SummaryMetadataDto normalizedMetadata = metadata != null
                ? new SummaryMetadataDto(
                        metadata.summaryId(),
                        metadata.summaryType(),
                        metadata.engineVersion(),
                        metadata.narrativeVersion(),
                        metadata.templateVersion(),
                        metadata.language(),
                        (metadata.currency() != null && !metadata.currency().isBlank())
                                ? metadata.currency().trim().toUpperCase(Locale.ROOT)
                                : DEFAULT_AUTHORITATIVE_CURRENCY)
                : new SummaryMetadataDto("", "", "", "", "", "en", DEFAULT_AUTHORITATIVE_CURRENCY);

        List<SummarySectionDto> filteredSections = summary.sections() == null
                ? List.of()
                : summary.sections().stream()
                        .filter(section -> section != null)
                        .map(section -> {
                            List<SummaryParagraphDto> allowedParagraphs = section.paragraphs() == null
                                    ? List.of()
                                    : section.paragraphs().stream()
                                            .filter(p -> !isProhibitedParagraph(p, excludedRecommendationIds))
                                            .toList();
                            return new SummarySectionDto(
                                    section.type(),
                                    section.title(),
                                    allowedParagraphs);
                        })
                        .filter(section -> !section.paragraphs().isEmpty())
                        .toList();

        return new FinancialSummaryDto(
                summary.version(),
                summary.scope(),
                summary.generatedAt(),
                normalizedMetadata,
                summary.state(),
                filteredSections);
    }

    private boolean isProhibitedParagraph(
            SummaryParagraphDto paragraph,
            Set<String> excludedRecommendationIds) {
        if (paragraph == null) {
            return true;
        }
        String key = normalizeToken(paragraph.key());
        if (PROHIBITED_PARAGRAPH_KEYS.contains(key)) {
            return true;
        }
        if (key.startsWith("action_") && excludedRecommendationIds.contains(key.substring(7))) {
            return true;
        }
        if (paragraph.relatedInsights() != null) {
            for (String domain : paragraph.relatedInsights()) {
                if (PROHIBITED_MVP_DOMAINS.contains(normalizeToken(domain))) {
                    return true;
                }
            }
        }
        if (paragraph.relatedRecommendations() != null) {
            for (String recId : paragraph.relatedRecommendations()) {
                if (excludedRecommendationIds.contains(normalizeToken(recId))) {
                    return true;
                }
            }
        }
        return false;
    }

    private Map<String, Object> filterMvpInsights(InsightsDto insights) {
        Map<String, Object> filtered = new LinkedHashMap<>();
        if (insights == null) {
            return filtered;
        }
        if (insights.income() != null) {
            filtered.put("income", insights.income());
        }
        if (insights.expenses() != null) {
            filtered.put("expenses", insights.expenses());
        }
        if (insights.savings() != null) {
            filtered.put("savings", insights.savings());
        }
        if (insights.cashflow() != null) {
            filtered.put("cashflow", insights.cashflow());
        }
        if (insights.cutoff() != null) {
            filtered.put("cutoff", insights.cutoff());
        }
        return filtered;
    }

    private String normalizeToken(String value) {
        return value == null ? "" : value.trim().toLowerCase(Locale.ROOT);
    }

    public record BuiltPrompt(
            AiProviderPrompt providerPrompt,
            String serializedContext) {
    }
}
