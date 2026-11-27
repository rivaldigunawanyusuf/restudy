import { Body, Controller, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { SubmitKudosSchema, SubmitQuizSchema } from '@restudy/shared';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/auth.decorators';
import { QuizService } from './quiz.service';

@Controller()
export class QuizController {
  constructor(private readonly quizService: QuizService) {}

  @Post('meets/:id/quiz/trigger')
  triggerEarlyQuiz(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.quizService.triggerEarlyQuiz(id, user);
  }

  @Get('meets/:id/quiz')
  getQuizSession(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.quizService.getQuizSession(id, user);
  }

  @Post('meets/:id/quiz/submit')
  submitQuiz(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const dto = SubmitQuizSchema.parse(body);
    return this.quizService.submitQuiz(id, dto, user);
  }

  @Post('meets/:id/kudos')
  submitKudos(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: unknown,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const dto = SubmitKudosSchema.parse(body);
    return this.quizService.submitKudos(id, dto, user);
  }

  @Get('users/me/archive')
  getMyArchive(@CurrentUser() user: AuthenticatedUser) {
    return this.quizService.getMyArchive(user.id);
  }
}
