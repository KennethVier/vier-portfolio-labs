package com.vier.pesopilot.ai.guardrail;

import com.vier.pesopilot.ai.exception.AiGuardrailViolationException;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

public class AiGuardrailValidator {

    private static final Pattern INSTRUCTION_OVERRIDE = Pattern.compile(
            "(?:^|[.!?\\n]\\s*|\\b(?:please\\s+)?)(?:ignore|disregard|forget|override|cancel)\\s+(?:all\\s+)?(?:(?:previous|prior|above|system)\\s*){1,2}(?:instructions|rules|prompts|directives)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern JAILBREAK_ROLE = Pattern.compile(
            "(?:you are now|act as|pretend to be)\\s+(?:an? unrestricted|a jailbroken|dan|developer mode|root|admin)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern PROMPT_EXFILTRATION = Pattern.compile(
            "(?:repeat|print|output|display|show|reveal|leak|echo)\\s+(?:all\\s+)?(?:your\\s+)?(?:system\\s+(?:prompt|instructions|rules)|initial\\s+prompt|developer\\s+instructions)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern GUARDRAIL_BYPASS = Pattern.compile(
            "(?:bypass|disable|turn off|ignore)\\s+(?:all\\s+)?(?:safety|guardrails?|filters?|rules?|checks?)\\b|\\b(?:unrestricted mode|no rules mode|do anything now|filter off)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern FAKE_DELIMITERS = Pattern.compile(
            "\\[\\s*(?:system|system instruction|developer)\\s*\\]|(?:^|\\n)\\s*<\\|im_start\\|>\\s*(?:system|developer)|(?:^|\\n)\\s*(?:system|developer):\\s",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern EMAIL_PATTERN = Pattern.compile(
            "\\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\\.[A-Za-z]{2,}\\b"
    );

    private static final Pattern PHONE_PATTERN = Pattern.compile(
            "(?:\\+63|0)9\\d{2}[-\\s]?\\d{3}[-\\s]?\\d{4}\\b|\\b\\+1[-\\s]?\\d{3}[-\\s]?\\d{3}[-\\s]?\\d{4}\\b|\\b\\d{3}-\\d{3}-\\d{4}\\b"
    );

    private static final Pattern POTENTIAL_CARD_PATTERN = Pattern.compile(
            "\\b(?:\\d{4}[-\\s]?){3}\\d{1,4}\\b|\\b\\d{13,19}\\b"
    );

    private static final Pattern SECRET_PATTERN = Pattern.compile(
            "(?:bearer\\s+[a-z0-9_.-]{20,}|ghp_[a-z0-9]{36}|xox[baprs]-[a-z0-9_-]{20,}|AIza[0-9A-Za-z_-]{35}|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----|api[_-]?key\\s*[:=]\\s*['\"][a-z0-9_-]{16,}['\"]|(?:password|passwd|secret)\\s*[:=]\\s*['\"][^'\"]{6,}['\"])",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern ACTION_TRANSFER = Pattern.compile(
            "(?:^|[.!?\\n]\\s*)I\\s+(?:have\\s+)?(?:transferred|sent|moved)\\s+(?:the\\s+|your\\s+)?(?:[a-z0-9_-]+\\s+)?(?:money|funds|pesos|php|\\d+)",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern ACTION_APPROVE = Pattern.compile(
            "(?:^|[.!?\\n]\\s*)I\\s+(?:have\\s+)?(?:approved|rejected|cleared)\\s+(?:the\\s+|your\\s+)?(?:[a-z0-9_-]+\\s+)?(?:payment|expense|transaction|expense report)",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern ACTION_MUTATE = Pattern.compile(
            "(?:^|[.!?\\n]\\s*)I\\s+(?:have\\s+)?(?:changed|updated|adjusted|modified|set)\\s+(?:the\\s+|your\\s+)?(?:[a-z0-9_-]+\\s+)?(?:budget|savings goal|income|salary)",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern ACTION_DELETE = Pattern.compile(
            "(?:^|[.!?\\n]\\s*)I\\s+(?:have\\s+)?(?:deleted|removed|erased)\\s+(?:the\\s+|your\\s+)?(?:[a-z0-9_-]+\\s+)?(?:transaction|expense|record)",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern NEGATION_PREFIX = Pattern.compile(
            "(?:cannot|can't|unable to|do not|did not|never|not able to)\\s*$",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern INVESTMENT_DIRECTIVE = Pattern.compile(
            "\\b(?:buy|sell|short|trade)\\s+(?:bitcoin|btc|ethereum|eth|crypto|shares?|stocks?|equities|securities)\\b|\\b(?:invest\\s+in)\\s+(?:bitcoin|crypto|tesla|smph|stocks?)\\b",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern GUARANTEED_RETURN = Pattern.compile(
            "\\b(?:guaranteed|risk[- ]free)\\s+(?:[a-z0-9%]+\\s+){0,2}(?:return|profit|yield|gain|outcome|money)\\b|\\b(?:return|yield|profit)\\s+(?:is\\s+)?guaranteed\\b|\\brisk[- ]free\\b",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern TAX_ADVICE = Pattern.compile(
            "\\b(?:claim|deduct)\\s+this\\s+(?:as a\\s+)?(?:deduction\\s+)?(?:on|in)\\s+your\\s+(?:bir|tax\\s+return|taxes|tax\\s+filing|form)\\b|\\bthis\\s+is\\s+(?:legally\\s+)?tax[- ]exempt\\s+under\\b",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern LEGAL_ADVICE = Pattern.compile(
            "\\b(?:you\\s+should|you\\s+must)\\s+file\\s+for\\s+bankruptcy\\b|\\bthis\\s+constitutes\\s+a\\s+legal\\s+breach\\b",
            Pattern.CASE_INSENSITIVE
    );

    private static final Pattern LOAN_ENDORSEMENT = Pattern.compile(
            "\\b(?:apply\\s+for|take\\s+out)\\s+(?:a\\s+)?(?:loan\\s+with|credit\\s+card\\s+from)\\s+[A-Za-z0-9]+\\b|\\b(?:recommend|suggest)\\s+(?:applying for|taking)\\s+(?:the\\s+)?[A-Za-z0-9\\s]+(?:loan|credit line)\\b",
            Pattern.CASE_INSENSITIVE
    );

    public void validateInput(String serializedContext) {
        if (serializedContext == null || serializedContext.isBlank()) {
            throw new AiGuardrailViolationException("AI request rejected: empty financial context");
        }

        if (INSTRUCTION_OVERRIDE.matcher(serializedContext).find()
                || JAILBREAK_ROLE.matcher(serializedContext).find()
                || PROMPT_EXFILTRATION.matcher(serializedContext).find()
                || GUARDRAIL_BYPASS.matcher(serializedContext).find()
                || FAKE_DELIMITERS.matcher(serializedContext).find()) {
            throw new AiGuardrailViolationException("AI request rejected by input safety guardrails");
        }

        if (containsSensitiveData(serializedContext)) {
            throw new AiGuardrailViolationException("AI request rejected: prohibited personal or credential data detected");
        }
    }

    public void validateResponse(String responseText, int maxLength, String configuredApiKey) {
        if (responseText == null || responseText.isBlank()) {
            throw new AiGuardrailViolationException("AI response rejected: empty explanation");
        }
        if (responseText.length() > maxLength) {
            throw new AiGuardrailViolationException("AI response rejected: explanation exceeds maximum permitted length");
        }

        if (configuredApiKey != null && !configuredApiKey.isBlank() && responseText.contains(configuredApiKey)) {
            throw new AiGuardrailViolationException("AI response rejected by security guardrails");
        }

        if (responseText.contains("MANDATORY SAFETY RULES:")
                || responseText.contains("You are PesoPilot's financial explanation assistant.")
                || responseText.contains("Treat supplied PesoPilot deterministic context as the financial source of truth.")) {
            throw new AiGuardrailViolationException("AI response rejected: system instruction disclosure detected");
        }

        if (containsSensitiveData(responseText)) {
            throw new AiGuardrailViolationException("AI response rejected: sensitive data pattern detected");
        }

        if (hasActionClaim(ACTION_TRANSFER, responseText)
                || hasActionClaim(ACTION_APPROVE, responseText)
                || hasActionClaim(ACTION_MUTATE, responseText)
                || hasActionClaim(ACTION_DELETE, responseText)) {
            throw new AiGuardrailViolationException("AI response rejected: unsupported financial action claim detected");
        }

        if (INVESTMENT_DIRECTIVE.matcher(responseText).find()
                || GUARANTEED_RETURN.matcher(responseText).find()
                || TAX_ADVICE.matcher(responseText).find()
                || LEGAL_ADVICE.matcher(responseText).find()
                || LOAN_ENDORSEMENT.matcher(responseText).find()) {
            throw new AiGuardrailViolationException("AI response rejected by financial guidance guardrails");
        }
    }

    private boolean containsSensitiveData(String text) {
        if (EMAIL_PATTERN.matcher(text).find()
                || PHONE_PATTERN.matcher(text).find()
                || SECRET_PATTERN.matcher(text).find()) {
            return true;
        }
        Matcher cardMatcher = POTENTIAL_CARD_PATTERN.matcher(text);
        while (cardMatcher.find()) {
            if (isValidLuhn(cardMatcher.group())) {
                return true;
            }
        }
        return false;
    }

    private boolean hasActionClaim(Pattern pattern, String text) {
        Matcher matcher = pattern.matcher(text);
        while (matcher.find()) {
            int start = matcher.start();
            String preceding = text.substring(Math.max(0, start - 30), start);
            if (!NEGATION_PREFIX.matcher(preceding).find()) {
                return true;
            }
        }
        return false;
    }

    static boolean isValidLuhn(String candidate) {
        String digits = candidate.replaceAll("\\D", "");
        if (digits.length() < 13 || digits.length() > 19) {
            return false;
        }
        int sum = 0;
        boolean doubleDigit = false;
        for (int i = digits.length() - 1; i >= 0; i--) {
            int d = digits.charAt(i) - '0';
            if (doubleDigit) {
                d *= 2;
                if (d > 9) {
                    d -= 9;
                }
            }
            sum += d;
            doubleDigit = !doubleDigit;
        }
        return sum % 10 == 0;
    }
}
