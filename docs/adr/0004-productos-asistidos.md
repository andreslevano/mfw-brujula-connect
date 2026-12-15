# ADR 0004: Manglai, Sur y WM Suite se gestionan con tareas manuales

- **Estado:** Supuesto: pendiente de confirmar
- **Fecha:** 14 dic 2026

## Contexto

Manglai no tiene API conocida. Sur y WM Suite quedan fuera de la v1 como destinos de datos, pero se pueden contratar.

## Decisión

Los tres pasan a `pendiente_manual` y abren una tarea de alta o de baja. El estado solo cambia cuando alguien la cierra.

## Consecuencias

Una baja no se da por completada hasta cerrar sus tareas, y el objetivo de 15 minutos depende de una persona. TODO(brujula): ¿tiene API Manglai?
