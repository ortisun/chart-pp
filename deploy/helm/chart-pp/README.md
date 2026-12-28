# chart++ team workspace and presentation server

Follow the [Kubernetes installation guide](https://ortisun.github.io/chart-pp/operations/kubernetes/) to build the server image and create the application Secret. The chart requires `image.repository`, `host` and `existingSecret`. Keep credentials out of Helm values. See `values.yaml` for storage, Ingress, resource and registry settings.
