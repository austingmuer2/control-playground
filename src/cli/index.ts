import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { analyzeCadPath, runCompare, runEnvelope, runExport, runReplayUrl, runStress, runSuggest, toMarkdown, type EngineFlags } from "./engine";
import { compareMarkdown } from "../analysis/compare";

const HELP = `control-playground — AI-first aircraft design validation

Usage:
  control-playground analyze-cad <file> [--spec spec.json] [--units mm|m] [--markdown]
  control-playground stress-suite [--cad file | --spec spec.json] [--markdown]
  control-playground failure-envelope [--cad file | --spec spec.json] [--markdown]
  control-playground suggest-changes [--cad file | --spec spec.json] [--markdown]
  control-playground replay-url [--cad file | --spec spec.json] [--base-url URL]
  control-playground compare <cadA> <cadB> [--spec-a specA.json] [--spec-b specB.json] [--units mm|m] [--markdown]
  control-playground export --format ardupilot-params|gazebo-sdf|all [--cad file | --analysis cad.json | --design design.json] [--spec spec.json] [--out dir]
`;

export async function main(argv = process.argv.slice(2)): Promise<number> {
  const { command, flags, positional } = parseArgs(argv);
  if (!command || command === "help" || flags.help) {
    process.stdout.write(HELP);
    return 0;
  }

  try {
    if (command === "analyze-cad") {
      const file = positional[0];
      if (!file) throw new Error("analyze-cad requires a CAD file path");
      const result = await analyzeCadPath(file, flags);
      writeResult(result, flags.markdown, "CAD analysis");
      return result.ok ? 0 : 2;
    }
    if (command === "stress-suite") {
      const result = await runStress(flags);
      writeResult(result, flags.markdown, "Stress suite");
      return 0;
    }
    if (command === "failure-envelope") {
      const result = await runEnvelope(flags);
      writeResult(result, flags.markdown, "Failure envelope");
      return 0;
    }
    if (command === "suggest-changes") {
      const result = await runSuggest(flags);
      writeResult(result, flags.markdown, "Design suggestions");
      return 0;
    }
    if (command === "replay-url") {
      const result = await runReplayUrl(flags);
      writeResult(result, flags.markdown, "Replay URL");
      return 0;
    }
    if (command === "export") {
      try {
        const result = await runExport(flags);
        writeResult(result, flags.markdown, "SITL handoff export");
        return result.ok ? 0 : 2;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        writeResult(
          {
            ok: false,
            validation_status: "fail",
            errors: [message],
            warnings: [],
          },
          flags.markdown,
          "SITL handoff export",
        );
        return 2;
      }
    }
    if (command === "compare") {
      const cadA = positional[0];
      const cadB = positional[1];
      if (!cadA || !cadB) throw new Error("compare requires two CAD file paths");
      const result = await runCompare(cadA, cadB, flags);
      if (flags.markdown) process.stdout.write(compareMarkdown(result));
      else {
        const json = {
          a: result.a,
          b: result.b,
          rows: result.rows,
          improved: result.improved,
          regressed: result.regressed,
          unchanged: result.unchanged,
        };
        process.stdout.write(`${JSON.stringify(json, null, 2)}\n`);
      }
      return 0;
    }
    throw new Error(`Unknown command "${command}"`);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    process.stderr.write(`${message}\n`);
    return 1;
  }
}

function writeResult(payload: unknown, markdown: boolean | undefined, title: string): void {
  if (markdown) process.stdout.write(toMarkdown(title, payload));
  else process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`);
}

export function parseArgs(argv: string[]): { command: string | undefined; flags: EngineFlags & { help?: boolean }; positional: string[] } {
  const flags: EngineFlags & { help?: boolean } = {};
  const positional: string[] = [];
  let command: string | undefined;
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]!;
    if (!command && !token.startsWith("-")) {
      command = token;
      continue;
    }
    if (token === "--help" || token === "-h") flags.help = true;
    else if (token === "--markdown") flags.markdown = true;
    else if (token === "--envelope") flags.envelope = true;
    else if (token === "--spec") flags.specPath = argv[++i];
    else if (token === "--spec-a") flags.specPathA = argv[++i];
    else if (token === "--spec-b") flags.specPathB = argv[++i];
    else if (token === "--cad") flags.cadPath = argv[++i];
    else if (token === "--units") flags.units = argv[++i] as EngineFlags["units"];
    else if (token === "--frame") flags.frame = argv[++i] as EngineFlags["frame"];
    else if (token === "--base-url") flags.baseUrl = argv[++i];
    else if (token === "--design") flags.designPath = argv[++i];
    else if (token === "--analysis") flags.analysisPath = argv[++i];
    else if (token === "--format") flags.format = argv[++i] as EngineFlags["format"];
    else if (token === "--out") flags.outDir = argv[++i];
    else if (!token.startsWith("-")) positional.push(token);
    else throw new Error(`Unknown flag ${token}`);
  }
  return { command, flags, positional };
}

export function isDirectCliInvocation(argv1 = process.argv[1], moduleUrl = import.meta.url): boolean {
  if (!argv1) return false;
  let resolved: string;
  try {
    resolved = realpathSync(argv1);
  } catch {
    resolved = argv1;
  }
  try {
    return resolved === fileURLToPath(moduleUrl);
  } catch {
    return /(?:^|[\\/])(?:cli|control-playground)(?:\.(?:js|ts))?$/.test(resolved.replace(/\\/g, "/"));
  }
}

if (isDirectCliInvocation()) {
  main().then((code) => {
    process.exitCode = code;
  });
}
