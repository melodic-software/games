# Glossary

What the nouns mean that libraries, tools and servers share.

## Terms

### Acknowledge

In screen feedback, an agent confirms that it has read a [batch](#batch). Until then the batch is delivered again.

### Available

In screen feedback, the agent is ready for comments.

### Batch

The comments and replies that a person sends to the agent in one step.

### Callout

What the agent says about one target on a page. A **finding** is any judgment of the target, and is shown with its evidence and the number of its sources. A **note** only explains or asks; its links are for further reading. A comment that answers a callout is about the target of the callout, and names the callout.

### Comment

What a person says about one or more targets, or about a whole page. A [reply](#reply) continues the [conversation](#conversation) about it.

### Conversation

A [comment](#comment) with all its [replies](#reply). In code: thread.

### Disconnected

In screen feedback, the tool itself has stopped. Until it runs again, the agent hears nothing.

### Draft

In screen feedback, a comment, a reply or an answer that the person has not sent.

### Harness

An AI coding tool or MCP host client that launches registered MCP servers and mediates user approval. Distinct from the organization term [harness](https://github.com/melodic-software/standards/blob/main/standards/process/automation-glossary.md#harness), an agent CLI runtime that runs a Stage.

### Hosted page

In screen feedback, a page on a server that loads the tool with a script and sends comments to a service.

### Look

How something appears or sounds, as chosen among design options.

### Mark

In screen feedback, what a person draws on the page to show the [target](#target) of a comment: a point, a rectangle, an ellipse, an arrow or a line.

### Module

A library or a tool: one folder with its module manifest. Distinct from an [ECMAScript module](https://tc39.es/ecma262/#sec-modules), which is one file of code.

### Module manifest

The file `module.json` in the folder of a module. It says what the module is for, when to use it, and how it is tested.

### Not responding

In screen feedback, the agent has open work and has given no sign for 5 minutes.

### Offline

In screen feedback, the agent is not listening and has shown no progress.

### Preflight

A runtime startup check that verifies required external binaries and capabilities before a command runs, failing fast when required tools are missing or degrading gracefully when optional capabilities are unavailable. Distinct from [gh-preflight](https://github.com/melodic-software/gh-preflight), the local pre-PR repository check CLI.

### Presence

In screen feedback, what a person sees of the agent, of what was sent to it, and of the tool: [available](#available), [working](#working), [not responding](#not-responding), [offline](#offline), [disconnected](#disconnected), [sent](#sent) or [read](#read).

### Read

In screen feedback, the agent has read what was sent.

### Reply

In screen feedback, what the agent or the person adds to a comment. Each reply of the agent has a status: in progress, done, declined, or a question. What a person says to a question of a [request](#request) is an answer.

### Request

In screen feedback, steps that an agent, or the page itself, asks the person to go through on the page. Each is answered or skipped.

### Resolved

In screen feedback, a comment that the agent has done or declined, or that the person withdrew.

### Round

A set of options or briefs evaluated together: design questions answered beside a running game, or generated images ranked and picked from one brief.

### Rule

One thing that the repository linter holds a repository to, such as its layout or the size of its files. `repository-linter.json` sets its options or turns it off, unless it is a rule that always runs.

### Sent

In screen feedback, the agent has not yet read what was sent.

### Session

In screen feedback, the time in which an agent and the pages opened from one working copy belong together. It ends one minute after the last page was closed.

### Snapshot

The state of a page when the person marked a target: URL, viewport, browser, and what went before: the last actions, page errors and failed requests.

### Source set

A folder of a module that says where its code runs, such as `browser` or `node`. All source sets of a module are one package. The [Gradle](https://docs.gradle.org/current/userguide/building_java_projects.html#sec:java_source_sets) term.

### Spot

In design options and the tuning panel, a marked point; screen feedback calls it [target](#target). In a design answer it says what to keep or change in a picture, video or sound; in a tuning panel it names one value of one subject.

### Target

What a comment or a callout is about: a thing, a point, an area, a drawing or words on a page, or a callout whose own target is not on the page. The [W3C Web Annotation](https://www.w3.org/TR/annotation-model/#bodies-and-targets) term.

### Theme

In screen feedback, a named set of colors, sizes and edges of the tool.

### Unread

In screen feedback, a reply of the agent that the person has not read.

### View

In image comparison, the point and zoom that every picture is seen at.

### Working

In screen feedback, the agent is busy. Its current step is shown.
