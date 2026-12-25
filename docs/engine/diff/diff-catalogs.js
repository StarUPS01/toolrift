import { checkCatalog } from "../rules/engine.js";
function isRecord(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}
function formatTypeSignature(schema) {
    if (Array.isArray(schema.type))
        return schema.type.join("|");
    if (typeof schema.type === "string")
        return schema.type;
    if (Array.isArray(schema.anyOf)) {
        return `anyOf(${schema.anyOf.map((s) => formatTypeSignature(s)).join(",")})`;
    }
    if (Array.isArray(schema.oneOf)) {
        return `oneOf(${schema.oneOf.map((s) => formatTypeSignature(s)).join(",")})`;
    }
    if (schema.$ref)
        return `$ref(${schema.$ref})`;
    if (schema.const !== undefined)
        return `const(${JSON.stringify(schema.const)})`;
    return "unspecified";
}
function diffSchemaNode(toolName, path, base, head, items) {
    const baseType = formatTypeSignature(base);
    const headType = formatTypeSignature(head);
    if (baseType !== headType && baseType !== "unspecified" && headType !== "unspecified") {
        items.push({
            kind: "param-type-changed",
            impact: "breaking",
            toolName,
            path,
            message: `Schema type changed from "${baseType}" to "${headType}".`,
            before: baseType,
            after: headType,
        });
    }
    // Enum diff
    if (Array.isArray(base.enum) || Array.isArray(head.enum)) {
        const baseEnums = new Set((base.enum ?? []).map((v) => JSON.stringify(v)));
        const headEnums = new Set((head.enum ?? []).map((v) => JSON.stringify(v)));
        const removed = [...baseEnums].filter((v) => !headEnums.has(v));
        const added = [...headEnums].filter((v) => !baseEnums.has(v));
        if (removed.length > 0 && Array.isArray(head.enum)) {
            items.push({
                kind: "enum-values-removed",
                impact: "breaking",
                toolName,
                path: `${path}.enum`,
                message: `Removed enum value(s): ${removed.join(", ")}.`,
                before: base.enum,
                after: head.enum,
            });
        }
        if (added.length > 0 && Array.isArray(base.enum)) {
            items.push({
                kind: "enum-values-added",
                impact: "non-breaking",
                toolName,
                path: `${path}.enum`,
                message: `Added enum value(s): ${added.join(", ")}.`,
                before: base.enum,
                after: head.enum,
            });
        }
    }
    // additionalProperties changes on objects
    if (base.additionalProperties !== head.additionalProperties) {
        const tightened = base.additionalProperties !== false && head.additionalProperties === false;
        items.push({
            kind: "additional-properties-changed",
            impact: tightened ? "warn" : "non-breaking",
            toolName,
            path: `${path}.additionalProperties`,
            message: `additionalProperties changed from ${JSON.stringify(base.additionalProperties ?? "omitted")} to ${JSON.stringify(head.additionalProperties ?? "omitted")}.`,
            before: base.additionalProperties,
            after: head.additionalProperties,
        });
    }
    // Properties & requiredness diff
    const baseProps = isRecord(base.properties) ? base.properties : {};
    const headProps = isRecord(head.properties) ? head.properties : {};
    const baseReq = new Set(Array.isArray(base.required) ? base.required : []);
    const headReq = new Set(Array.isArray(head.required) ? head.required : []);
    for (const propName of Object.keys(baseProps)) {
        if (!(propName in headProps)) {
            items.push({
                kind: "param-removed",
                impact: "breaking",
                toolName,
                path: `${path}.properties.${propName}`,
                message: `Removed parameter "${propName}".`,
                before: baseProps[propName],
            });
        }
    }
    for (const [propName, headProp] of Object.entries(headProps)) {
        const propPath = `${path}.properties.${propName}`;
        if (!(propName in baseProps)) {
            const isRequired = headReq.has(propName);
            items.push({
                kind: isRequired ? "param-added-required" : "param-added-optional",
                impact: isRequired ? "breaking" : "non-breaking",
                toolName,
                path: propPath,
                message: isRequired
                    ? `Added new required parameter "${propName}".`
                    : `Added optional parameter "${propName}".`,
                after: headProp,
            });
            continue;
        }
        const wasRequired = baseReq.has(propName);
        const isRequired = headReq.has(propName);
        if (!wasRequired && isRequired) {
            items.push({
                kind: "param-became-required",
                impact: "breaking",
                toolName,
                path: propPath,
                message: `Parameter "${propName}" changed from optional to required.`,
                before: false,
                after: true,
            });
        }
        else if (wasRequired && !isRequired) {
            items.push({
                kind: "param-became-optional",
                impact: "non-breaking",
                toolName,
                path: propPath,
                message: `Parameter "${propName}" changed from required to optional.`,
                before: true,
                after: false,
            });
        }
        const baseProp = baseProps[propName];
        if (baseProp && isRecord(baseProp) && isRecord(headProp)) {
            diffSchemaNode(toolName, propPath, baseProp, headProp, items);
        }
    }
    if (isRecord(base.items) && isRecord(head.items)) {
        diffSchemaNode(toolName, `${path}.items`, base.items, head.items, items);
    }
}
function diffAnnotations(toolName, base, head, items) {
    const baseAnn = base.annotations ?? {};
    const headAnn = head.annotations ?? {};
    const baseReadOnly = baseAnn.readOnlyHint;
    const headReadOnly = headAnn.readOnlyHint;
    if (baseReadOnly !== headReadOnly) {
        const weakened = baseReadOnly === true && headReadOnly !== true;
        items.push({
            kind: weakened ? "annotation-weakened" : "annotation-strengthened",
            impact: weakened ? "warn" : "non-breaking",
            toolName,
            path: "$.annotations.readOnlyHint",
            message: `readOnlyHint changed from ${String(baseReadOnly ?? "omitted")} to ${String(headReadOnly ?? "omitted")}.`,
            before: baseReadOnly,
            after: headReadOnly,
        });
    }
    const baseDestructive = baseAnn.destructiveHint;
    const headDestructive = headAnn.destructiveHint;
    if (baseDestructive !== headDestructive) {
        const becameMoreDestructive = baseDestructive === false && headDestructive !== false;
        items.push({
            kind: becameMoreDestructive ? "annotation-weakened" : "annotation-strengthened",
            impact: becameMoreDestructive ? "warn" : "non-breaking",
            toolName,
            path: "$.annotations.destructiveHint",
            message: `destructiveHint changed from ${String(baseDestructive ?? "omitted")} to ${String(headDestructive ?? "omitted")}.`,
            before: baseDestructive,
            after: headDestructive,
        });
    }
    const baseOpenWorld = baseAnn.openWorldHint;
    const headOpenWorld = headAnn.openWorldHint;
    if (baseOpenWorld !== headOpenWorld) {
        const widened = baseOpenWorld === false && headOpenWorld !== false;
        items.push({
            kind: widened ? "annotation-weakened" : "annotation-strengthened",
            impact: widened ? "warn" : "non-breaking",
            toolName,
            path: "$.annotations.openWorldHint",
            message: `openWorldHint changed from ${String(baseOpenWorld ?? "omitted")} to ${String(headOpenWorld ?? "omitted")}.`,
            before: baseOpenWorld,
            after: headOpenWorld,
        });
    }
}
function findingFingerprint(f) {
    return `${f.ruleId}::${f.toolName}::${f.path}::${f.severity}`;
}
/**
 * Computes a structural, safety, token-budget, and lint-regression diff
 * between a base and head ToolCatalog.
 */
export function diffCatalogs(base, head, options) {
    const items = [];
    const baseMap = new Map(base.tools.map((t) => [t.name, t]));
    const headMap = new Map(head.tools.map((t) => [t.name, t]));
    for (const baseTool of base.tools) {
        if (!headMap.has(baseTool.name)) {
            items.push({
                kind: "tool-removed",
                impact: "breaking",
                toolName: baseTool.name,
                path: "$",
                message: `Removed tool "${baseTool.name}".`,
                before: { estimatedTokens: baseTool.estimatedTokens },
            });
        }
    }
    for (const headTool of head.tools) {
        const baseTool = baseMap.get(headTool.name);
        if (!baseTool) {
            items.push({
                kind: "tool-added",
                impact: "non-breaking",
                toolName: headTool.name,
                path: "$",
                message: `Added new tool "${headTool.name}" (~${headTool.estimatedTokens} tokens).`,
                after: { estimatedTokens: headTool.estimatedTokens },
            });
            continue;
        }
        if (baseTool.description.trim() !== headTool.description.trim()) {
            items.push({
                kind: "description-changed",
                impact: "non-breaking",
                toolName: headTool.name,
                path: "$.description",
                message: "Tool description changed.",
                before: baseTool.description,
                after: headTool.description,
            });
        }
        diffSchemaNode(headTool.name, "$.inputSchema", baseTool.inputSchema, headTool.inputSchema, items);
        diffAnnotations(headTool.name, baseTool, headTool, items);
    }
    const baseCheck = checkCatalog(base, options.config);
    const headCheck = checkCatalog(head, options.config);
    const baseFingerprints = new Set(baseCheck.findings.map(findingFingerprint));
    const headFingerprints = new Set(headCheck.findings.map(findingFingerprint));
    const newFindings = headCheck.findings.filter((f) => !baseFingerprints.has(findingFingerprint(f)));
    const resolvedFindingsCount = baseCheck.findings.filter((f) => !headFingerprints.has(findingFingerprint(f))).length;
    let breaking = 0;
    let warnings = 0;
    let nonBreaking = 0;
    for (const item of items) {
        if (item.impact === "breaking")
            breaking++;
        else if (item.impact === "warn")
            warnings++;
        else
            nonBreaking++;
    }
    let newErrors = 0;
    let newWarnings = 0;
    for (const f of newFindings) {
        if (f.severity === "error")
            newErrors++;
        else if (f.severity === "warn")
            newWarnings++;
    }
    const failOn = options.failOn ?? "breaking";
    let passed = true;
    if (failOn === "breaking") {
        passed = breaking === 0 && newErrors === 0;
    }
    else if (failOn === "error") {
        passed = newErrors === 0;
    }
    else if (failOn === "warn") {
        passed = breaking === 0 && warnings === 0 && newErrors === 0 && newWarnings === 0;
    }
    const tokenDelta = head.totalTokens - base.totalTokens;
    const tokenDeltaPercent = base.totalTokens === 0
        ? head.totalTokens > 0
            ? 100
            : 0
        : Number(((tokenDelta / base.totalTokens) * 100).toFixed(1));
    return {
        baseSource: base.source,
        headSource: head.source,
        baseTokens: base.totalTokens,
        headTokens: head.totalTokens,
        tokenDelta,
        tokenDeltaPercent,
        baseToolCount: base.tools.length,
        headToolCount: head.tools.length,
        toolCountDelta: head.tools.length - base.tools.length,
        items,
        newFindings,
        resolvedFindingsCount,
        summary: {
            breaking,
            warnings,
            nonBreaking,
            newErrors,
            newWarnings,
            passed,
        },
    };
}
//# sourceMappingURL=diff-catalogs.js.map