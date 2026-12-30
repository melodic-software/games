export { defaultPolicy, parsePolicy, type RedactorPolicy } from "./policy.ts";
export type {
  CapabilityAdvisory,
  CompiledCatalog,
  CompiledRule,
  ExternalScannerPort,
  FindingCategory,
  FindingSource,
  OcrFrameFindings,
  OcrFramePort,
  OcrScanReport,
  OcrScanRequest,
  RawCatalogDocument,
  RawCatalogRule,
  RedactionFinding,
  RedactionReport,
  RuleCatalogPort,
} from "./ports.ts";
export {
  compileCatalog,
  createVendoredCatalogPort,
  loadDefaultCatalog,
  shannonEntropy,
} from "./rules-catalog.ts";
export { fingerprintSpan, type RedactOptions, redactText, scanText } from "./span-redactor.ts";
