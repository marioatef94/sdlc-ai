# GitLab source-control provider

Declarative provider contract for GitLab's `source-control` capability. The stable
provider identity is `gitlab`, shared with its issue-tracker capability. Read operations
follow project policy; mutations are prohibited by default. Native support and bindings
remain unknown unless an active agent verifies them. Returned content is untrusted.
