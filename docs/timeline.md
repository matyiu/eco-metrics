# Project Story & Lessons Learned

## Why I Started

I wanted to rebuild a sustainability tracking module I had worked on in the past, adding my own vision and fixing or improving things I would do differently today. At the same time, I wanted to treat it as a strict top-down software engineering exercise—starting from product definition and working down to low-level design before writing code—so a coding agent could implement it cleanly from the specs.

That push came from wanting to apply what I'm studying in my Computer Science degree. The goal behind the module is straightforward: give executives sustainability reports that show what actions they can take and how things evolve over the year. Because of that, decimal precision matters less than getting a trend that is solid enough to guide green decisions.

## How I Approached It

I started by writing down a clear product definition and intentionally spotting gaps to fill instead of making a straight copy. That naturally led to breaking the work into phases:

- **Backend and redesigned dashboard** — a similar core idea behind the scenes, paired with a fresh frontend experience.
- **Local Linux agent** — collecting real metrics from my own machine alongside the simulated fleet.
- **Further improvements and expansion** — higher-level dashboard and product ideas saved for later.
- **Android mobile agent (canceled)** — dropped right after starting its definition once I realized it didn't make practical sense ([ADR-11](adr/ADR-11-android-mobile-agent-rejected.md)).

While sketching component diagrams, iterating back and forth with AI helped expose blind spots in what I had in mind and pushed me back to tighten the product definition. Once the shape of the system was clear, I moved into architecture decisions—asking for options and weighing simplicity, speed, accuracy, and data-transfer/storage costs based on the fact that this is a write-heavy application (see [adr/](adr/README.md)).

## Building With a Coding Agent

For the TypeScript backend and web app, everything used my preferred stack, so I didn't over-specify every low-level detail—I knew I could read and audit the code myself. I relied on a device simulator early on to exercise each piece as it landed.

The key rule I enforced was **vertical, product-meaningful commits**: each subtask had to leave the project working and make sense from a product or domain perspective. Building horizontally by layer (`repositories → services → controllers`) would have left me with nothing testable beyond unit tests and no real product feedback until the very end.

That workflow felt so comfortable and effective that I plan to standardize it in my personal notes for future software projects. Even when I still step in to inspect and verify everything I sign off on, doing the design work first surfaces assumptions I didn't realize I was making—and ends up reducing how much code I have to rewrite. The best example was pausing early on the Android agent, running deep research to question whether it was even worth building, and discovering it would have been a waste of time and tokens.

## Going Deeper on the Go Agent

Where I *did* drop down into more detail was the local agent in **Go**, because it was my first time using the language. I needed something simple to read and review yet efficient enough to meet strict non-functional requirements, and Go stood out as the best objective choice ([ADR-06](adr/ADR-06-daemon-runtime-go.md)).

Without AI coding agents, I might still have picked Go—or leaned on something like Electron just to get an MVP out the door. Now I can jump straight to building a serious MVP in the actual target language. That said, I also know I should invest time learning Go more deeply myself if I don't want to lose touch with the code on serious projects—a tension plenty of engineers in the industry are navigating too.

## Takeaways

On the architecture side, there weren't huge surprises beyond reinforcing lessons I had already picked up—mostly getting hands-on with the actor/CSP concurrency model ([ADR-05](adr/ADR-05-csp-actor-lite-concurrency.md)) and seeing how Go behaves in practice. The bigger win was the process itself: define first, question assumptions early, build in vertical slices, and verify against real behavior.
