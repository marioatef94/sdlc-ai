# Knowledge discovery conformance

Semantic knowledge discovery is adapter-native. The removed CLI-pilot evidence does not
prove the current skill contract.

Required conformance evidence must separately verify analysis confirmation, write
confirmation, scope and exclusion enforcement, untrusted-input handling, placement policy,
non-duplication between target and control repos, output validation, cancellation with zero
writes, and the final human decision.

The filesystem contract is lifecycle-sensitive. Before generation, an explicit existence
check may accept only path-does-not-exist and report that absence as expected. After
generation, the same absence is invalid output. During lifecycle preflight after claimed
initialization, absence is an inconsistent BLOCKED state. Permission, traversal, broken
link, and other accessibility failures always remain visible; never use `|| true` or an
equivalent catch-all.
