# Workspace Rules

## Change Approval & Conventional Commits

- After making any change to the repository, **stop and check with the user** whether they accept the change before committing.
- **Do not run `git commit` until the user explicitly says `accept`** (or otherwise explicitly approves that change).
- Once the user accepts, create a commit using the **Conventional Commits** format (`<type>(<optional scope>): <description>`, e.g., `feat(rules): add kong replacement validation`, `fix(ui): align side opponent tile slots`, `style(ui): enlarge round indicator badge`).
- Do not include unaccepted or unrelated staged changes in the commit without confirming with the user.
