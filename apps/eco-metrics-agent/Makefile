.PHONY: dev build test vet clean

VERSION ?= $(shell tr -d '[:space:]' < VERSION)
GIT_SHA := $(shell git rev-parse --short HEAD 2>/dev/null || echo "nogit")
DEV_VERSION := $(VERSION)-dev.$(GIT_SHA)
BIN_DIR := bin

dev:
	@mkdir -p $(BIN_DIR)
	go build -tags webkit2_41 -gcflags="all=-N -l" -ldflags="-X main.Version=$(DEV_VERSION)" -o $(BIN_DIR)/ecometrics-$(DEV_VERSION) ./cmd/ecometrics
	@ln -sf ecometrics-$(DEV_VERSION) $(BIN_DIR)/ecometrics-dev
	@echo "Built debug binary: $(BIN_DIR)/ecometrics-$(DEV_VERSION) (symlink: $(BIN_DIR)/ecometrics-dev)"

build:
	@mkdir -p $(BIN_DIR)
	go build -tags webkit2_41 -ldflags="-s -w -X main.Version=$(VERSION)" -o $(BIN_DIR)/ecometrics-$(VERSION) ./cmd/ecometrics
	@echo "Built binary: $(BIN_DIR)/ecometrics-$(VERSION)"

test:
	go test -race ./...

vet:
	go vet -tags webkit2_41 ./...

clean:
	rm -rf $(BIN_DIR)
