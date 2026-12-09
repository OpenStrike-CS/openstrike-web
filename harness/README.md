# harness

Agent configuration for this repo.

`install.sh` writes a short pointer file for each harness that points
back at `AGENTS.md`. It does not copy the rules. One home, no drift:
a rule that exists in three files is a rule that is wrong in two of
them within a month.

```sh
harness/install.sh          # both
harness/install.sh claude
harness/install.sh opencode
```

The files it writes are gitignored. They are local configuration, not
part of the repo.
