# Windows-native synthetic Electron transport qualification (unshipped)

This hosted CI-only harness stages the separately qualified Win64 Job Object
control host without changing it. Only disposable analytic STL test geometry
is generated. Never copy this folder into the actual Iron Foundry installer,
enable it in the normal app, or submit a private mesh.

Setup (verified local developer inputs only):

- Keep this folder next to native-bridge-dev, including its preload.cjs and
  pair_renderer.js. None of the Linux-only backend files are executed.
- Supply the exact reviewed synthetic worker sources from the existing Windows
  23-control qualification folder. prepare.py pins all seven files before
  changing the synthetic fixture's data I/O and making PowerShell stage-only.
  guard.cpp is never changed. Preserve LF; do not permit Git autocrlf.
- Use unpacked stock Electron 45.7.0 Windows x64, from the official runtime
  ZIP already verified at SHA-256
  911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82.
- A hosted x64 runner must already provide PowerShell 7, Python and a working
  x64 MinGW g++. The reviewed stage recipe uses the official checksum-pinned
  embedded Python ZIP, not a system install.

    pwsh -NoProfile -File ./run.ps1 -GuardSource PATH_TO_PINNED_SYNTHETIC_SOURCE -ElectronExe PATH_TO_ELECTRON_EXE

The isolated renderer receives two deterministic synthetic models via its
closed local protocol, passes the bytes through the same fixed bounded IPC,
and reads one actual working-copy result plus verified receipt. The pre-existing
guard atomically contains workers at CreateProcess, verifies the assignment
before resume, and proves kill-on-close for both a running child and its
descendant. Successful execution also requires all 23 controls and the exact
60-triangle, 3084-byte native STL digest. Checksums are verified in main;
each byte crossing back through IPC contributes to the renderer's own
per-chunk hash proof. Only sanitized structured evidence is printed.

This is not a Windows dense-pair result, original artist data, application
IPC enablement, a Windows installer, or a print qualification. The existing
guard owns its Job handle and the Electron broker can terminate that guard
when it is alive, but **external hard termination of Electron itself** with
an active guard is not qualified here. Do not expose this app gate until
that remaining Windows lifetime and scratch-cleanup behavior is verified.

## Connected synthetic NTFS stage (this variant)

The synthetic renderer must first finish returning and verifying the actual
3,084-byte, 60-facet 23-control Job Object output. A second zero-argument
instance of that same guard then opens the existing held result and commits
its exact bytes with the verified Windows NTFS open-handle algorithm. It
doesn't generate a replacement test mesh.

Only the trusted host selects the single test-owned destination in fresh
private scratch. It issues a 30-second, one-use lease bound to the actual
window/main frame, specific job, ordered source SHA-256 values and reviewed
output bytes. The guarded helper verifies its fixed source/receipt and refuses
lease expiry or revocation before commit. On process exit the host checks
the same lease and destination hashes and removes the disposable output.
The renderer supplies no path, lease token, file chooser, or new command.

The same PowerShell command above runs this connected test. It reports
WINDOWS_ELECTRON_JOB_CONTROL_TO_NTFS_PASS only if both guarded phases complete,
the host reads back the exact same bytes and all job scratch is cleaned.
The normal Windows application has no connection to this experiment. It
does not test a native chooser, end-to-end kill recovery or printability.
