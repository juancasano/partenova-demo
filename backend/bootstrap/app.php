<?php

use Illuminate\Auth\AuthenticationException;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Exceptions\ThrottleRequestsException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpKernel\Exception\HttpException;
use Symfony\Component\HttpKernel\Exception\NotFoundHttpException;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
        apiPrefix: 'api/v1',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        $middleware->redirectGuestsTo(fn (Request $request): ?string => $request->is('api/*') ? null : '/');

        $proxies = array_values(array_filter(array_map(
            'trim',
            explode(',', (string) env('TRUSTED_PROXIES', '127.0.0.1,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16')),
        )));

        if ($proxies !== []) {
            $middleware->trustProxies(at: $proxies);
        }
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*') || $request->expectsJson(),
        );
        $exceptions->render(function (AuthenticationException $exception, Request $request): ?JsonResponse {
            return $request->is('api/*') ? response()->json(['message' => 'Debes iniciar sesión.'], 401) : null;
        });
        $exceptions->render(function (NotFoundHttpException $exception, Request $request): ?JsonResponse {
            return $request->is('api/*') ? response()->json(['message' => 'Recurso no encontrado.'], 404) : null;
        });
        $exceptions->render(function (ThrottleRequestsException $exception, Request $request): ?JsonResponse {
            return $request->is('api/*')
                ? response()->json(['message' => 'Demasiados intentos. Vuelve a intentarlo en un momento.'], 429, $exception->getHeaders())
                : null;
        });
        $exceptions->render(function (HttpException $exception, Request $request): ?JsonResponse {
            return $request->is('api/*') && $exception->getStatusCode() === 409
                ? response()->json(['message' => $exception->getMessage()], 409)
                : null;
        });
    })->create();
