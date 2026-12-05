# Golden files

Each `*.json` file in this folder is one golden case. The original program, `hinge-bushing-generator`
(Python), ran on its synthetic sample data to make the files. The port must give the same exit code,
standard output, standard error, and written files.

A case holds `args` (the command line), `exit`, `stdout`, `stderr`, and `files` (files the command wrote).
An argument that starts with `@` is a path inside this repository. The inputs are in `inputs/`.

Cases: clean, defect, and edge inputs for `check`, `compute` (text and JSON), `coupon`, `fit`, and `presets`.
The edge cases cover integer inputs, exact rounding ties, unsorted results, and many errors in one file.
