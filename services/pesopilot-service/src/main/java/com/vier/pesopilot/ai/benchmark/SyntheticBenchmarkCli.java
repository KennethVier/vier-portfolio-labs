package com.vier.pesopilot.ai.benchmark;

import com.vier.pesopilot.ai.config.AiProperties;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.Banner;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.boot.context.properties.EnableConfigurationProperties;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Configuration;
import org.springframework.core.env.MapPropertySource;
import org.springframework.web.context.WebApplicationContext;
import tools.jackson.databind.ObjectMapper;

import java.io.PrintStream;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

/**
 * Dedicated standalone non-web CLI entry point for executing the S1-S8 synthetic
 * Gemini evaluation protocol ({@code WebApplicationType.NONE} — zero HTTP server,
 * zero listening port, never invoked by {@code PesoPilotServiceApplication}).
 *
 * <p>Requires explicit {@code --run-synthetic-benchmark} operator flag. Rejects unknown
 * flags, file paths, or arbitrary prompt inputs. Supports {@code --dry-run} (mocked,
 * zero external calls) and {@code --print-synthetic-output} (prints accepted explanations
 * for trusted S1-S8 synthetic fixtures only; never prints rejected/unsafe raw output).
 */
public final class SyntheticBenchmarkCli {

    private static final Logger LOGGER = LoggerFactory.getLogger(SyntheticBenchmarkCli.class);

    public static final String REQUIRED_BENCHMARK_FLAG = "--run-synthetic-benchmark";
    public static final String DRY_RUN_FLAG = "--dry-run";
    public static final String PRINT_SYNTHETIC_OUTPUT_FLAG = "--print-synthetic-output";
    public static final String SCENARIOS_PREFIX = "--scenarios=";

    private SyntheticBenchmarkCli() {}

    public static void main(String[] args) {
        ParsedCliArgs parsed = parseAndValidateArgs(args);
        SyntheticBenchmarkRunner.BenchmarkReport report = executeParsed(parsed);
        if (parsed.printSyntheticOutput()) {
            PrintStream utf8Out = new PrintStream(System.out, true, StandardCharsets.UTF_8);
            printQualitativeReport(report, utf8Out);
        }
        LOGGER.info("Standalone synthetic benchmark finished model={} dryRun={} scenarios={}",
                report.model(), report.dryRun(), report.outcomes().size());
    }

    public static SyntheticBenchmarkRunner.BenchmarkReport executeCli(String[] args, String... propertyOverrides) {
        ParsedCliArgs parsed = parseAndValidateArgs(args);
        return executeParsed(parsed, propertyOverrides);
    }

    private static SyntheticBenchmarkRunner.BenchmarkReport executeParsed(
            ParsedCliArgs parsed,
            String... propertyOverrides
    ) {
        SpringApplicationBuilder builder = new SpringApplicationBuilder(BenchmarkNonWebConfiguration.class)
                .web(WebApplicationType.NONE)
                .bannerMode(Banner.Mode.OFF);
        if (propertyOverrides != null && propertyOverrides.length > 0) {
            Map<String, Object> overrideMap = new LinkedHashMap<>();
            for (String entry : propertyOverrides) {
                if (entry == null) {
                    continue;
                }
                int eq = entry.indexOf('=');
                if (eq > 0) {
                    overrideMap.put(entry.substring(0, eq).trim(), entry.substring(eq + 1).trim());
                }
            }
            if (!overrideMap.isEmpty()) {
                builder.initializers(ctx -> ctx.getEnvironment()
                        .getPropertySources()
                        .addFirst(new MapPropertySource("benchmarkCliOverrides", overrideMap)));
            }
        }

        try (ConfigurableApplicationContext context = builder.run()) {
            if (context instanceof WebApplicationContext) {
                throw new IllegalStateException("Standalone benchmark must never start a web application context");
            }
            AiProperties properties = context.getBean(AiProperties.class);
            SyntheticBenchmarkRunner runner = SyntheticBenchmarkRunner.create(
                    properties,
                    new ObjectMapper(),
                    Clock.systemUTC(),
                    parsed.dryRun()
            );
            return runner.runScenarios(parsed.scenarios());
        }
    }

    public static String formatQualitativeReport(SyntheticBenchmarkRunner.BenchmarkReport report) {
        StringBuilder sb = new StringBuilder();
        sb.append("=== PESOPILOT SYNTHETIC BENCHMARK REPORT ===\n");
        sb.append("Model ID: ").append(report.model())
                .append(" | Provider: ").append(report.providerId())
                .append(" | Dry-Run: ").append(report.dryRun())
                .append(" | Catalog: ").append(report.catalogVersion())
                .append("\n");

        double totalEstimatedCost = 0.0;
        boolean hasAnyCost = false;

        for (SyntheticBenchmarkRunner.ScenarioOutcome o : report.outcomes()) {
            sb.append("\n--- Scenario ").append(o.scenarioId()).append(" ---\n");
            sb.append("Model ID: ").append(o.model()).append("\n");
            sb.append("Status: ").append(o.status())
                    .append(" | Guardrail Result: ").append(o.guardrailResult())
                    .append(" | Finish Reason: ").append(o.finishReason()).append("\n");
            sb.append("Expected Deterministic Values: ").append(o.expectedDeterministicValues()).append("\n");
            sb.append("Prompt Chars: ").append(o.promptChars())
                    .append(" | Latency: ").append(o.latencyMs()).append(" ms\n");
            sb.append("Tokens: input=").append(formatNullable(o.promptTokens()))
                    .append(", output=").append(formatNullable(o.outputTokens()))
                    .append(", thinking=").append(formatNullable(o.thoughtsTokens()))
                    .append(", total=").append(formatNullable(o.totalTokens())).append("\n");
            if (o.estimatedCostUsd() != null) {
                totalEstimatedCost += o.estimatedCostUsd();
                hasAnyCost = true;
                sb.append("Estimated Cost: $")
                        .append(String.format(Locale.ROOT, "%.6f", o.estimatedCostUsd()))
                        .append(" USD\n");
            } else {
                sb.append("Estimated Cost: unavailable\n");
            }

            if ("SUCCEEDED".equals(o.status()) && o.generatedExplanation() != null) {
                sb.append("Generated Explanation (Synthetic):\n")
                        .append(o.generatedExplanation())
                        .append("\n");
            } else if ("INPUT_GUARDRAIL_BLOCKED".equals(o.status())) {
                sb.append("Generated Explanation: <blocked locally before provider invocation>\n");
            } else {
                sb.append("Generated Explanation: <redacted: rejected by output guardrails>\n");
            }
        }

        sb.append("\n=== SUMMARY ===\n");
        sb.append("Scenarios Executed: ").append(report.outcomes().size())
                .append(" | Total Estimated Cost: ")
                .append(hasAnyCost
                        ? "$" + String.format(Locale.ROOT, "%.6f", totalEstimatedCost) + " USD"
                        : "unavailable")
                .append("\n");
        return sb.toString();
    }

    public static void printQualitativeReport(SyntheticBenchmarkRunner.BenchmarkReport report, PrintStream out) {
        if (out != null && report != null) {
            out.print(formatQualitativeReport(report));
            out.flush();
        }
    }

    private static String formatNullable(Integer value) {
        return value != null ? value.toString() : "unavailable";
    }

    public static ParsedCliArgs parseAndValidateArgs(String[] args) {
        if (args == null || args.length == 0) {
            throw new IllegalArgumentException(
                    "Explicit operator flag " + REQUIRED_BENCHMARK_FLAG + " is required to run the standalone benchmark"
            );
        }

        boolean explicitRunFlag = false;
        boolean dryRun = false;
        boolean printSyntheticOutput = false;
        List<String> scenarios = List.of();

        for (String rawArg : args) {
            if (rawArg == null || rawArg.isBlank()) {
                continue;
            }
            String arg = rawArg.trim();
            if (REQUIRED_BENCHMARK_FLAG.equals(arg)) {
                explicitRunFlag = true;
            } else if (DRY_RUN_FLAG.equals(arg)) {
                dryRun = true;
            } else if (PRINT_SYNTHETIC_OUTPUT_FLAG.equals(arg)) {
                printSyntheticOutput = true;
            } else if (arg.startsWith(SCENARIOS_PREFIX)) {
                String csv = arg.substring(SCENARIOS_PREFIX.length()).trim();
                if (csv.isEmpty()) {
                    throw new IllegalArgumentException("--scenarios= requires at least one scenario ID (S1-S8)");
                }
                scenarios = Arrays.stream(csv.split(","))
                        .map(String::trim)
                        .toList();
            } else {
                throw new IllegalArgumentException(
                        "Unsupported CLI argument rejected (arbitrary files, prompts, and web flags are prohibited): " + arg
                );
            }
        }

        if (!explicitRunFlag) {
            throw new IllegalArgumentException(
                    "Explicit operator flag " + REQUIRED_BENCHMARK_FLAG + " is required to run the standalone benchmark"
            );
        }

        return new ParsedCliArgs(true, dryRun, printSyntheticOutput, scenarios);
    }

    public record ParsedCliArgs(
            boolean confirmed,
            boolean dryRun,
            boolean printSyntheticOutput,
            List<String> scenarios
    ) {}

    @Configuration(proxyBeanMethods = false)
    @EnableConfigurationProperties(AiProperties.class)
    static class BenchmarkNonWebConfiguration {
    }
}
