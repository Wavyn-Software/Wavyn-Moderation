#!/usr/bin/env bash

clear

RED='\033[1;31m'
YELLOW='\033[1;33m'
GREEN='\033[1;32m'
BLUE='\033[1;34m'
NC='\033[0m'

if [ -d .git/rebase-merge ] || [ -d .git/rebase-apply ]; then
  echo -e "${RED}Hay un rebase en progreso.${NC}"
  echo -e "${BLUE}Ejecuta: git rebase --abort o git rebase --continue${NC}"

elif [ -n "$(git ls-files -u)" ]; then
  echo -e "${RED}Hay conflictos sin resolver.${NC}"
  git diff --name-only --diff-filter=U

elif [ -n "$(git status --porcelain)" ]; then
  echo -e "${YELLOW}Hay cambios sin commit.${NC}"
  git status --short
  echo ""
  echo -e "${BLUE}Haz commit o git stash antes de actualizar.${NC}"

else
  echo -e "${BLUE}Actualizando repositorio...${NC}"

  if git pull --no-rebase; then
    echo -e "${GREEN}Repositorio actualizado correctamente.${NC}"
  else
    echo -e "${RED}Error al hacer git pull.${NC}"
    exit 1
  fi
fi
