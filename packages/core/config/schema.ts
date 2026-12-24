/**
 * The configuration schema: sources, outputs, endpoints and schedules for one or more
 * project setups. {@linkcode validateConfig} checks a parsed document and reports every
 * problem at once, each with the path of the offending value.
 *
 * @module
 */

/** A service the pipeline talks to (SPARQL, REST or OAI-PMH). */
export interface EndpointConfig {
  kind: "sparql" | "rest" | "oai-pmh";
  /** Base URL. For a REST endpoint, `{id}` / `{id:encoded}` are replaced per item. */
  url: string;
}

/** Where the list of works comes from. */
export interface EntriesSourceConfig {
  /** Name of a SPARQL entry in `endpoints`. */
  endpoint: string;
  query: string;
  /** A pull with fewer unique items than this share of the previous list stops the run (0..1). */
  minShare: number;
  /** Entries are saved here when pulled. */
  file: string;
}

/** A service that can return an abstract for an item that has the given Wikidata property. */
export interface AbstractSourceConfig {
  name: string;
  /** Name of a REST entry in `endpoints`; its url holds the `{id}` placeholder. */
  endpoint: string;
  property: { id: string; label: string };
  /** Path of the abstract in the JSON the service returns, e.g. `message.abstract`. */
  path: string;
}

export interface SourcesConfig {
  entries: EntriesSourceConfig;
  /** Tried in order. */
  abstracts: AbstractSourceConfig[];
  /** Name of the REST endpoint used for licence and publisher lookups. */
  licence: string;
}

export interface OutputsConfig {
  processed: string;
  deletedTemplate: string;
  reducedEntries: string;
  logs: string;
  publicReport: string;
  /** SQLite snapshot of the records, for exact tombstones. Off when absent. */
  snapshot?: string;
}

export interface ProcessingConfig {
  initialOffset: number;
  /** Rest between batches, in milliseconds. */
  delay: number;
  batchSize: number;
}

export interface ScheduleConfig {
  name: string;
  /** Seconds-resolution cron expression, e.g. `0 56 6 * * 1`. */
  cron: string;
  enabled: boolean;
}

/**
 * What happens to the corpus repository after a run. `mode` names a publisher
 * (built in: `none`, `commit`, `push`, `pr`); others can be registered in code.
 */
export interface PublishConfig {
  mode: string;
  /** Git remote, default `origin`. */
  remote?: string;
  /** Branch the corpus repository is published to; for `pr` the branch the PR is opened from. */
  branch?: string;
  /** Branch a PR targets, default `main`. */
  base?: string;
  /** `owner/name` on GitHub, needed for `pr`. */
  repository?: string;
  /** Name of the environment variable that holds the access token. The token is never in the config. */
  tokenEnv?: string;
}

/** Where the corpus repository (the data, separate from the processor) is checked out. */
export interface CorpusConfig {
  /** Directory of the corpus checkout. `{corpus}` in outputs and entries paths stands for it. */
  dir: string;
  publish?: PublishConfig;
}

/** One project setup. */
export interface ProjectConfig {
  /** Optional: without it `{corpus}` is `./corpus` and nothing is published. */
  corpus?: CorpusConfig;
  sources: SourcesConfig;
  outputs: OutputsConfig;
  endpoints: Record<string, EndpointConfig>;
  processing: ProcessingConfig;
  schedules: ScheduleConfig[];
}

/** A whole config document. */
export interface Config {
  version: 1;
  /** The project used when none is named. Defaults to the only project, or the first one. */
  default?: string;
  projects: Record<string, ProjectConfig>;
}

/** Thrown for an invalid config; `issues` lists every problem as `path: message`. */
export class ConfigError extends Error {
  constructor(public issues: string[], source?: string) {
    super(
      `Invalid config${source ? ` (${source})` : ""}: ${issues.length} problem${
        issues.length === 1 ? "" : "s"
      }\n  - ${issues.join("\n  - ")}`,
    );
    this.name = "ConfigError";
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const show = (v: unknown) => (v === undefined ? "nothing" : JSON.stringify(v));

class Checker {
  issues: string[] = [];
  add(path: string, message: string) {
    this.issues.push(`${path}: ${message}`);
  }
  obj(v: unknown, path: string, known: string[]): Obj | null {
    if (!isObj(v)) {
      this.add(path, `expected a mapping, got ${show(v)}`);
      return null;
    }
    for (const key of Object.keys(v)) {
      if (!known.includes(key)) {
        this.add(
          `${path}.${key}`,
          `unknown key (expected one of: ${known.join(", ")})`,
        );
      }
    }
    return v;
  }
  str(o: Obj, key: string, path: string): string {
    const v = o[key];
    if (typeof v !== "string" || v.trim() === "") {
      this.add(`${path}.${key}`, `expected a non-empty string, got ${show(v)}`);
      return "";
    }
    return v;
  }
  num(o: Obj, key: string, path: string, min: number, max = Infinity): number {
    const v = o[key];
    if (typeof v !== "number" || !Number.isFinite(v) || v < min || v > max) {
      const range = max === Infinity
        ? `>= ${min}`
        : `between ${min} and ${max}`;
      this.add(`${path}.${key}`, `expected a number ${range}, got ${show(v)}`);
      return min;
    }
    return v;
  }
}

const CRON_FIELD = /^(\*|\d+(-\d+)?)(\/\d+)?(,(\*|\d+(-\d+)?)(\/\d+)?)*$/;
/** A light shape check: 5 or 6 whitespace-separated cron fields. */
export function looksLikeCron(expr: string): boolean {
  const parts = expr.trim().split(/\s+/);
  return (parts.length === 5 || parts.length === 6) &&
    parts.every((p) => CRON_FIELD.test(p) || /^[\w*?/,#-]+$/.test(p));
}

function checkProject(c: Checker, raw: unknown, path: string): void {
  const p = c.obj(raw, path, [
    "corpus",
    "sources",
    "outputs",
    "endpoints",
    "processing",
    "schedules",
  ]);
  if (!p) return;

  // endpoints
  const endpoints: Record<string, EndpointConfig["kind"]> = {};
  const ep = c.obj(
    p.endpoints,
    `${path}.endpoints`,
    Object.keys(isObj(p.endpoints) ? p.endpoints : {}),
  );
  for (const [name, v] of Object.entries(ep ?? {})) {
    const e = c.obj(v, `${path}.endpoints.${name}`, ["kind", "url"]);
    if (!e) continue;
    const kind = e.kind;
    if (kind !== "sparql" && kind !== "rest" && kind !== "oai-pmh") {
      c.add(
        `${path}.endpoints.${name}.kind`,
        `expected sparql, rest or oai-pmh, got ${show(kind)}`,
      );
    } else endpoints[name] = kind;
    const url = c.str(e, "url", `${path}.endpoints.${name}`);
    if (url) {
      try {
        new URL(url.replace(/\{[^}]*\}/g, "x"));
      } catch {
        c.add(`${path}.endpoints.${name}.url`, `not a valid URL: ${show(url)}`);
      }
    }
  }
  const needEndpoint = (name: string, kind: string, at: string) => {
    if (!name) return;
    if (!(name in endpoints)) {
      c.add(
        at,
        `endpoint ${show(name)} is not defined under endpoints (have: ${
          Object.keys(endpoints).join(", ") || "none"
        })`,
      );
    } else if (endpoints[name] !== kind) {
      c.add(
        at,
        `endpoint ${show(name)} is a ${
          endpoints[name]
        } endpoint, expected ${kind}`,
      );
    }
  };

  // sources
  const s = c.obj(p.sources, `${path}.sources`, [
    "entries",
    "abstracts",
    "licence",
  ]);
  if (s) {
    const ep = `${path}.sources.entries`;
    const e = c.obj(s.entries, ep, ["endpoint", "query", "minShare", "file"]);
    if (e) {
      needEndpoint(c.str(e, "endpoint", ep), "sparql", `${ep}.endpoint`);
      c.str(e, "query", ep);
      c.num(e, "minShare", ep, 0, 1);
      c.str(e, "file", ep);
    }
    if (!Array.isArray(s.abstracts)) {
      c.add(
        `${path}.sources.abstracts`,
        `expected a list, got ${show(s.abstracts)}`,
      );
    } else {
      const names = new Set<string>();
      s.abstracts.forEach((v, i) => {
        const ap = `${path}.sources.abstracts[${i}]`;
        const a = c.obj(v, ap, ["name", "endpoint", "property", "path"]);
        if (!a) return;
        const name = c.str(a, "name", ap);
        if (names.has(name)) {
          c.add(`${ap}.name`, `duplicate source name ${show(name)}`);
        }
        names.add(name);
        needEndpoint(c.str(a, "endpoint", ap), "rest", `${ap}.endpoint`);
        c.str(a, "path", ap);
        const prop = c.obj(a.property, `${ap}.property`, ["id", "label"]);
        if (prop) {
          const id = c.str(prop, "id", `${ap}.property`);
          if (id && !/^P\d+$/.test(id)) {
            c.add(
              `${ap}.property.id`,
              `expected a Wikidata property like P356, got ${show(id)}`,
            );
          }
          c.str(prop, "label", `${ap}.property`);
        }
      });
    }
    needEndpoint(
      c.str(s, "licence", `${path}.sources`),
      "rest",
      `${path}.sources.licence`,
    );
  }

  // corpus
  if (p.corpus !== undefined) {
    const cp = c.obj(p.corpus, `${path}.corpus`, ["dir", "publish"]);
    if (cp) {
      c.str(cp, "dir", `${path}.corpus`);
      if (cp.publish !== undefined) {
        const pp = `${path}.corpus.publish`;
        const pub = c.obj(cp.publish, pp, [
          "mode",
          "remote",
          "branch",
          "base",
          "repository",
          "tokenEnv",
        ]);
        if (pub) {
          const mode = c.str(pub, "mode", pp);
          for (const k of ["remote", "branch", "base", "tokenEnv"]) {
            if (pub[k] !== undefined) c.str(pub, k, pp);
          }
          if (pub.repository !== undefined) {
            const r = c.str(pub, "repository", pp);
            if (r && !/^[\w.-]+\/[\w.-]+$/.test(r)) {
              c.add(`${pp}.repository`, `expected owner/name, got ${show(r)}`);
            }
          }
          if (mode === "pr" && pub.repository === undefined) {
            c.add(`${pp}.repository`, "required when mode is pr");
          }
        }
      }
    }
  }

  // outputs
  const o = c.obj(p.outputs, `${path}.outputs`, [
    "processed",
    "deletedTemplate",
    "reducedEntries",
    "logs",
    "publicReport",
    "snapshot",
  ]);
  if (o) {
    for (
      const k of [
        "processed",
        "deletedTemplate",
        "reducedEntries",
        "logs",
        "publicReport",
      ]
    ) c.str(o, k, `${path}.outputs`);
    if (o.snapshot !== undefined) c.str(o, "snapshot", `${path}.outputs`);
  }

  // processing
  const pr = c.obj(p.processing, `${path}.processing`, [
    "initialOffset",
    "delay",
    "batchSize",
  ]);
  if (pr) {
    c.num(pr, "initialOffset", `${path}.processing`, 0);
    c.num(pr, "delay", `${path}.processing`, 0);
    c.num(pr, "batchSize", `${path}.processing`, 1);
  }

  // schedules
  if (!Array.isArray(p.schedules)) {
    c.add(
      `${path}.schedules`,
      `expected a list (may be empty), got ${show(p.schedules)}`,
    );
  } else {
    p.schedules.forEach((v, i) => {
      const sp = `${path}.schedules[${i}]`;
      const sc = c.obj(v, sp, ["name", "cron", "enabled"]);
      if (!sc) return;
      c.str(sc, "name", sp);
      const cron = c.str(sc, "cron", sp);
      if (cron && !looksLikeCron(cron)) {
        c.add(`${sp}.cron`, `not a cron expression: ${show(cron)}`);
      }
      if (typeof sc.enabled !== "boolean") {
        c.add(
          `${sp}.enabled`,
          `expected true or false, got ${show(sc.enabled)}`,
        );
      }
    });
  }
}

/**
 * Checks a parsed document against the schema.
 *
 * @param raw the parsed YAML, JSON or TOML
 * @param source a file name for error messages
 * @throws {ConfigError} listing every problem found
 */
export function validateConfig(raw: unknown, source?: string): Config {
  const c = new Checker();
  const root = c.obj(raw, "config", ["version", "default", "projects"]);
  if (root) {
    if (root.version !== 1) {
      c.add("config.version", `expected 1, got ${show(root.version)}`);
    }
    const projects = isObj(root.projects) ? root.projects : null;
    if (!projects || Object.keys(projects).length === 0) {
      c.add(
        "config.projects",
        `expected at least one project, got ${show(root.projects)}`,
      );
    } else {
      for (const [name, p] of Object.entries(projects)) {
        checkProject(c, p, `projects.${name}`);
      }
      if (
        root.default !== undefined &&
        (typeof root.default !== "string" || !(root.default in projects))
      ) {
        c.add(
          "config.default",
          `expected one of the projects (${
            Object.keys(projects).join(", ")
          }), got ${show(root.default)}`,
        );
      }
    }
  }
  if (c.issues.length) throw new ConfigError(c.issues, source);
  return raw as Config;
}

/** The project named `name`, else the config's `default`, else the only or first project. */
export function selectProject(
  config: Config,
  name?: string,
): { name: string; project: ProjectConfig } {
  const wanted = name ?? config.default ?? Object.keys(config.projects)[0];
  const project = config.projects[wanted];
  if (!project) {
    throw new ConfigError([
      `project ${show(wanted)} not found (have: ${
        Object.keys(config.projects).join(", ")
      })`,
    ]);
  }
  return { name: wanted, project };
}

/** Fills an endpoint URL template: `{id}` as is, `{id:encoded}` URL-encoded. */
export function fillUrl(template: string, id: string): string {
  return template.replaceAll("{id:encoded}", encodeURIComponent(id)).replaceAll(
    "{id}",
    id,
  );
}
