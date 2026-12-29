---
title: "Install chart++ on Kubernetes"
type: guide
area: operations
date: 2026-12-28
summary: "Build the team image, configure credentials, install the Helm chart with persistent storage and upgrade a release."
---

# Install chart++ on Kubernetes

The Helm chart starts one server in a StatefulSet. It uses a ClusterIP service on port 80 and a persistent volume mounted at `/data`. The container runs as user 1000 with a read-only root filesystem and a temporary directory at `/tmp`.

Use Kubernetes 1.25 or later, Helm, kubectl and a registry accessible to your nodes. Check the cluster context first. This example uses the namespace `knowledge`, the Helm release `stories` and a TLS Secret named `stories-tls`. Use a different hostname for each application and a separate release name if you install both in one namespace.

## Build the image

Check out the release and replace the registry address. Build for the architecture of your nodes.

```sh
git clone --branch v0.2.0 https://github.com/ortisun/chart-pp.git
cd chart-pp
IMAGE=registry.example.org/knowledge/chart-pp
docker build -f deploy/teams.Dockerfile -t "$IMAGE:0.2.0" .
docker push "$IMAGE:0.2.0"
kubectl config current-context
kubectl create namespace knowledge
```

Skip namespace creation if it already exists. For a private registry, add the name of an existing registry Secret to `imagePullSecrets` as a list of objects such as `[{name: registry-login}]`.

## Prepare credentials

Use a separate key for every user. For a first account, create the file outside your checkout.

```sh
umask 077
printf 'LC_TEAM_KEYS={"alice":"%s"}\n' "$(openssl rand -hex 32)" > "$HOME/chart-pp.env"
```

Keep Alice's key in a password manager. Give each person only their own key. For single sign-on, configure the [trusted proxy](run-a-team-server.md#put-the-service-behind-single-sign-on) and store `LC_PROXY_SECRET` in the file instead. An OIDC proxy can authenticate users through [Hodor](https://ortisun.github.io/hodor/). The proxy must verify the user and set the trusted headers before forwarding requests to chart++.

SQLite stores the workspace on the claim by default. To use a dedicated PostgreSQL database, add `LC_DATABASE_URL` to the file before the first start. Changing the URL does not move existing data.

```sh
kubectl -n knowledge create secret generic chart-pp-config --from-env-file="$HOME/chart-pp.env"
```

Keep credentials out of values files and command arguments. Kubernetes exposes the Secret as environment variables. Restart the StatefulSet after rotating them.

## Install

Save the following as `stories-values.yaml`. Set `host` to the actual DNS name without scheme or path. The application receives it as an HTTPS origin in `LC_ORIGIN`. Create the TLS Secret in the same namespace and point DNS at the Ingress controller. If you already terminate TLS on an external proxy, omit the Ingress block and route to `stories-chart-pp` on port 80.

```yaml
host: chart-pp.example.org
existingSecret: chart-pp-config
image:
  repository: registry.example.org/knowledge/chart-pp
ingress:
  enabled: true
  className: nginx
  tlsSecret: stories-tls
persistence:
  size: 5Gi
```

Replace the class name with the controller installed in your cluster. The default storage class must support ReadWriteOnce volumes writable by group 1000. To choose a class, set `persistence.storageClass`. To reuse a claim in the namespace, specify `persistence.existingClaim` before installing. Adjust `resources` for your workload.

```sh
helm upgrade --install stories ./deploy/helm/chart-pp -n knowledge -f stories-values.yaml --wait --timeout 5m
kubectl -n knowledge rollout status statefulset/stories-chart-pp
kubectl -n knowledge get pods,pvc,service,ingress
```

You can replace the local chart path with the downloaded [Helm package](https://github.com/ortisun/chart-pp/releases/download/v0.2.0/chart-pp-0.2.0.tgz). The application image is built separately.

Open the public address, sign in with the individual key and create a workspace. Verify that an unauthenticated call to `/api/session` returns HTTP 401.

## Upgrade or remove

Follow the [database upgrade plan](run-a-team-server.md#upgrade-the-team-database) before changing the image. Keep traffic closed through the version and data checks.

Back up the database, volume and Secrets. Read the release notes for schema changes. Build and push the new image under the matching version tag and run the same upgrade command from the new checkout. The image tag defaults to the chart's application version. Keep the same Helm release name, namespace and claim settings. A single replica implies a brief interruption. To expand a claim, use the storage provider's procedure, since the StatefulSet volume template is immutable.

Use `helm history stories -n knowledge` to inspect revisions. If the database is compatible, use `helm rollback stories REVISION -n knowledge --wait` with the previous revision number. This only rolls back Kubernetes resources. Restore data separately when needed.

Run `helm uninstall stories -n knowledge` to remove the server. The claim, external Secrets and database remain. Keep backups before deleting any retained resources.

## History

| Date | What changed |
|---|---|
| 2026-12-29 | Use the 0.2.0 image and Helm package and link the database upgrade plan. |
| 2026-12-28 | Install, verify and upgrade the first Helm chart for the team server. |
