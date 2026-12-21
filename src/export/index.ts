import { buildArduPilotExport } from "./ardupilot";
import { buildGazeboSdf } from "./gazebo";
import { normalizeExportInput } from "./normalize";
import type { ExportFormat, ExportInput, ExportResult, ValidationStatus } from "./types";
import { BASELINE_LABEL, SI_UNITS } from "./types";
import { isPositiveDefiniteInertia, satisfiesInertiaTriangle } from "./validate";

export { convertInertiaToKgM2, convertLengthToM, convertMassToKg, formatSi } from "./units";
export { fluToFrdPoint, fluToFrdTensor, frdToFluPoint, frdToFluTensor } from "./frames";
export { isPositiveDefiniteInertia } from "./validate";
export type {
  ArduPilotMetadata,
  ExportDesign,
  ExportFormat,
  ExportInput,
  ExportResult,
  ValidationStatus,
} from "./types";
export { BASELINE_LABEL } from "./types";

export function exportHandoff(input: ExportInput): ExportResult {
  const format = normalizeFormat(input.format);
  const normalized = normalizeExportInput({ ...input, format });
  const errors = [...normalized.errors];
  const warnings = [...normalized.warnings];

  if (normalized.design) {
    if (!isPositiveDefiniteInertia(normalized.design.inertiaFlu)) {
      errors.push("Inertia tensor is not positive definite.");
    } else if (!satisfiesInertiaTriangle(normalized.design.inertiaFlu)) {
      warnings.push("Inertia tensor is positive definite but violates the rigid-body triangle inequality.");
    }
  }

  const frames = {
    gazebo_body: "FLU" as const,
    gazebo_world: "ENU" as const,
    ardupilot_body: "FRD" as const,
    ardupilot_nav: "NED" as const,
    source: normalized.sourceFrame,
  };

  if (!normalized.design || errors.length > 0) {
    return {
      ok: false,
      validation_status: "fail",
      format,
      baseline_label: BASELINE_LABEL,
      source: normalized.source,
      warnings,
      errors,
      coordinate_frames: frames,
      units: SI_UNITS,
    };
  }

  const ardupilot = format === "gazebo-sdf" ? undefined : buildArduPilotExport(normalized.design);
  if (ardupilot) warnings.push(...ardupilot.warnings);
  const gazeboSdf = format === "ardupilot-params" ? undefined : buildGazeboSdf(normalized.design);
  const status: ValidationStatus = warnings.length > 0 ? "warn" : "pass";

  const result: ExportResult = {
    ok: true,
    validation_status: status,
    format,
    baseline_label: BASELINE_LABEL,
    source: normalized.design.source,
    warnings,
    errors,
    coordinate_frames: frames,
    units: SI_UNITS,
  };
  if (ardupilot) result.ardupilot = { param: ardupilot.param, metadata: ardupilot.metadata };
  if (gazeboSdf) {
    result.gazebo = {
      sdf: gazeboSdf,
      units: SI_UNITS,
      coordinate_frame: { body: "FLU", world: "ENU" },
    };
  }
  return result;
}

export function isExportFormat(value: unknown): value is ExportFormat {
  return value === "ardupilot-params" || value === "gazebo-sdf" || value === "all";
}

function normalizeFormat(format: ExportFormat | string): ExportFormat {
  if (!isExportFormat(format)) {
    throw new Error(`Unknown export format "${String(format)}". Use ardupilot-params, gazebo-sdf, or all.`);
  }
  return format;
}
