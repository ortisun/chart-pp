# lonely-chart/devicon

The 788 drawings of Devicon via @iconify-json/devicon, release 1.2.96, in their owners' colors,
written by `tools/import_cloud.py`. They are trademarks of their owners, outside the
project's licenses: read [LICENSE](LICENSE) and
[decision record 46](../../../docs/architecture/decisions/0046-the-icons-of-the-clouds-and-the-logos-in-color-keep-their-owners-colors.md).

A story imports the set and names a drawing by its identifier:

```yaml
imports:
  - assets: lonely-chart/devicon
```

and then `asset: devicon.aarch64`.

The importer left out 4 files it cannot bring to the shapes of a set:

*   `linux.svg`: it is larger than 100 KiB once its shapes are written out.
*   `llvm.svg`: it is larger than 100 KiB once its shapes are written out.
*   `nano.svg`: it is larger than 100 KiB once its shapes are written out.
*   `zustand.svg`: it is larger than 100 KiB once its shapes are written out.
