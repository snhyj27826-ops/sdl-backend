import { AppModule } from './app.module';

// Loading the root module fails when it imports a file that no longer exists,
// which no other test would notice.
describe('AppModule', () => {
  it('loads with every feature module it imports', () => {
    const imports = Reflect.getMetadata('imports', AppModule) as unknown[];
    expect(imports.length).toBeGreaterThan(0);
    expect(imports.every(Boolean)).toBe(true);
  });
});
