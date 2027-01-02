# Glossary

What the nouns mean that libraries, tools and servers share.

## Terms

### Answer

In screen feedback, what the agent says about one comment: in progress, done, a question, or declined.

### Batch

The comments and replies that a person sends to the agent in one step.

### Callout

An explanation that the agent attaches to a target on a page.

### Comment

What a person says about one or more targets, or about a whole page. A **reply** continues the conversation about it.

### Harness

An AI coding tool or MCP host client that launches registered MCP servers and mediates user approval. Distinct from the organization term [harness](https://github.com/melodic-software/standards/blob/main/standards/process/automation-glossary.md#harness), an agent CLI runtime that runs a Stage.

### Look

How something appears or sounds, as chosen among design options. In image comparison, the point and zoom that every picture is seen at.

### Module

A library or a tool: one folder with its module manifest. Distinct from an [ECMAScript module](https://tc39.es/ecma262/#sec-modules), which is one file of code.

### Module manifest

The file `module.json` in the folder of a module. It says what the module is for, when to use it, and how it is tested.

### Preflight

A runtime startup check that verifies required external binaries and capabilities before a command runs, failing fast when required tools are missing or degrading gracefully when optional capabilities are unavailable. Distinct from [gh-preflight](https://github.com/melodic-software/gh-preflight), the local pre-PR repository check CLI.

### Round

A set of options or briefs evaluated together: design questions answered beside a running game, or generated images ranked and picked from one brief.

### Rule

One thing that the repository linter holds a repository to, such as its layout or the size of its files. `repository-linter.json` sets its options or turns it off, unless it is a rule that always runs.

### Snapshot

The state of a page when the person marked a target: address, window, and the last actions.

### Source set

A folder of a module that says where its code runs, such as `browser` or `node`. All source sets of a module are one package. The [Gradle](https://docs.gradle.org/current/userguide/building_java_projects.html#sec:java_source_sets) term.

### Spot

A marked point. In a design answer it says what to keep or change in a picture, film or sound; in a tuning panel it names one value of one subject.

### Target

What a comment or a callout is about: a thing, a point, an area, a drawing or words on a page. The [W3C Web Annotation](https://www.w3.org/TR/annotation-model/#bodies-and-targets) term. In a module manifest, one part of a module that has its own test command, or a reason for having none.
