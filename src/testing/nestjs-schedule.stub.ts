/**
 * Jest stand-in for @nestjs/schedule.
 *
 * Version 12 ships as ESM only. Node 22 loads it from CommonJS at runtime (require(esm)), but
 * Jest's CommonJS runtime cannot, so every spec that imports a service using SchedulerRegistry
 * would fail to parse. Unit tests never run the scheduler, so a stub is all they need.
 * Mapped in package.json → jest.moduleNameMapper; excluded from the build (tsconfig.build.json).
 */
export class SchedulerRegistry {
  addInterval(): void {}
  deleteInterval(): void {}
  doesExist(): boolean {
    return false;
  }
}

export class ScheduleModule {
  static forRoot(): typeof ScheduleModule {
    return ScheduleModule;
  }
}
